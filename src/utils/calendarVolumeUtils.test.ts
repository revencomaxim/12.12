import test from 'node:test';
import assert from 'node:assert/strict';
import { ScriptBlueprint } from '../types/script';
import {
  calculateCalendarVolumeSummary,
  formatDurationCompact,
} from './calendarVolumeUtils';

function makeScript(id: string, dayNumber: number, spokenWordsCount: number, targetLength = '~40 seconds'): ScriptBlueprint {
  const spoken = Array.from({ length: spokenWordsCount }, (_, i) => `word${i}`).join(' ');
  return {
    id,
    dayNumber,
    seriesTotal: 30,
    title: `Episode ${dayNumber}`,
    subtitle: 'Test Subtitle',
    category: 'Camera',
    targetLength,
    goal: 'Test goal',
    studioSetup: { framingAndLighting: 'Key light', bRollNeeded: 'Gym clip' },
    timeline: [
      {
        id: `${id}-b1`,
        timeSegment: '0:00 – 0:40',
        section: 'Full',
        visualCue: 'Talking head',
        onScreenText: 'TEST',
        spokenScript: spoken,
      },
    ],
    caption: 'Test caption',
    source: 'custom',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  };
}

test('formatDurationCompact formats seconds, minutes, and hours cleanly', () => {
  assert.equal(formatDurationCompact(0), '0s');
  assert.equal(formatDurationCompact(42), '42s');
  assert.equal(formatDurationCompact(60), '1m 00s');
  assert.equal(formatDurationCompact(125), '2m 05s');
  assert.equal(formatDurationCompact(1200), '20m 00s');
  assert.equal(formatDurationCompact(3665), '1h 01m');
});

test('calculateCalendarVolumeSummary handles empty script library', () => {
  const summary = calculateCalendarVolumeSummary([]);
  assert.equal(summary.activeScriptCount, 0);
  assert.equal(summary.totalEstimatedSeconds, 0);
  assert.equal(summary.remainingSlots, 30);
  assert.equal(summary.monthlyTargetSeconds, 1200);
  assert.equal(summary.volumeProgressPercent, 0);
  assert.equal(summary.statusLabel, 'No Active Scripts');
});

test('calculateCalendarVolumeSummary aggregates estimated duration, pacing counts, and sorted breakdown', () => {
  // At 150 WPM: 100w = 40s (on-target for ~40s), 50w = 20s (short), 150w = 60s (long)
  const scripts = [
    makeScript('s-3', 3, 150, '~40 seconds'),
    makeScript('s-1', 1, 100, '~40 seconds'),
    makeScript('s-2', 2, 50, '~40 seconds'),
  ];

  const summary = calculateCalendarVolumeSummary(scripts);
  assert.equal(summary.activeScriptCount, 3);
  assert.equal(summary.totalSpokenWords, 300);
  assert.equal(summary.totalEstimatedSeconds, 120); // 40 + 20 + 60
  assert.equal(summary.averageScriptSeconds, 40);
  assert.equal(summary.remainingSlots, 27);
  assert.equal(summary.calendarCoveragePercent, 10);
  assert.equal(summary.volumeProgressPercent, 10); // 120 / 1200
  assert.equal(summary.onTargetCount, 1);
  assert.equal(summary.shortCount, 1);
  assert.equal(summary.longCount, 1);
  assert.deepEqual(
    summary.breakdown.map((b) => b.dayNumber),
    [1, 2, 3]
  );
});

test('calculateCalendarVolumeSummary marks 30-day slate full when >= 30 scripts exist', () => {
  const scripts = Array.from({ length: 30 }, (_, i) => makeScript(`s-${i + 1}`, i + 1, 100));
  const summary = calculateCalendarVolumeSummary(scripts);
  assert.equal(summary.activeScriptCount, 30);
  assert.equal(summary.remainingSlots, 0);
  assert.equal(summary.calendarCoveragePercent, 100);
  assert.equal(summary.volumeProgressPercent, 100);
  assert.equal(summary.statusLabel, '30-Day Slate Full');
});
