import test from 'node:test';
import assert from 'node:assert/strict';
import type { ScriptBlueprint } from '../types/script';
import {
  BOARD_PAYLOAD_SAFE_MAX_BYTES,
  createBlankProductionBoard,
  createStoryboardFromScript,
  estimateBoardPayloadBytes,
  findActiveAtSecond,
  formatSecondsCompact,
  generateThreeMinuteSetupChecklist,
  kelvinToColorHex,
  parseTimeSegmentRange,
  sanitizeProductionBoardForSync,
  simplifyStrokePoints,
} from './storyboardUtils';

function createSixBeatScript(): ScriptBlueprint {
  const now = '2026-11-27T10:00:00.000Z';
  return {
    id: 'script-test-1',
    dayNumber: 31,
    seriesTotal: 30,
    title: 'Why 60fps Ruins Cinematic Footage',
    subtitle: 'Locking 180-Degree Shutter',
    category: 'Exposure',
    targetLength: '~40 seconds',
    goal: 'Show why 24fps at 1/50 adds real film motion blur.',
    studioSetup: {
      framingAndLighting:
        'Chest-up framing in chair, cool key light on the left, warm bulb glowing on back-left wall, Resolve open on back-right monitor.',
      bRollNeeded:
        'Split-screen: Top (60fps sports look) / Bottom (24fps film cadence). Close-up of shutter dial.',
    },
    timeline: [
      {
        id: 'b1',
        timeSegment: '0:00 – 0:04',
        section: 'Visual Hook',
        visualCue: 'Split-screen: Top (60fps sports look) / Bottom (24fps film cadence)',
        onScreenText: 'STOP SHOOTING 60FPS',
        spokenScript: 'If your gym videos feel like TV broadcast, your frame rate is the problem.',
      },
      {
        id: 'b2',
        timeSegment: '0:04 – 0:06',
        section: 'Retention Hook',
        visualCue: 'Dynamic punch-in on talking head',
        onScreenText: 'MOTION BLUR IS CINEMA',
        spokenScript: 'Cinema comes from motion blur.',
      },
      {
        id: 'b3',
        timeSegment: '0:06 – 0:16',
        section: 'Step 1',
        visualCue: 'B-Roll wide gym shot showing stiff dumbbells',
        onScreenText: '1. DITCH 60FPS',
        spokenScript: 'Stop filming every rep in 60fps.',
      },
      {
        id: 'b4',
        timeSegment: '0:16 – 0:26',
        section: 'Step 2',
        visualCue: 'Macro close-up camera dial locking 1/50',
        onScreenText: '2. 24FPS / 1/50',
        spokenScript: 'Lock 24fps and double your shutter.',
      },
      {
        id: 'b5',
        timeSegment: '0:26 – 0:36',
        section: 'Step 3',
        visualCue: 'Screwing ND filter onto lens',
        onScreenText: '3. LOCK WITH ND',
        spokenScript: 'Use an ND filter outdoors.',
      },
      {
        id: 'b6',
        timeSegment: '0:36 – 0:40',
        section: 'Final CTA',
        visualCue: 'Fast cut back to talking head',
        onScreenText: 'SAVE THIS PRESET',
        spokenScript: 'Save this before your next shoot.',
      },
    ],
    caption: 'Save this preset.',
    createdAt: now,
    updatedAt: now,
  };
}

test('createStoryboardFromScript builds 6 frames, split-screen hook, lighting floorplan, and timeline cues', () => {
  const script = createSixBeatScript();
  const board = createStoryboardFromScript(script, '2026-11-27T10:00:00.000Z');

  assert.equal(board.frames.length, 6);
  assert.equal(board.linkedScriptId, script.id);
  assert.equal(board.frames[0].splitScreenMode, 'raw-vs-graded');
  assert.equal(board.frames[0].startSec, 0);
  assert.equal(board.frames[0].endSec, 4);
  assert.equal(board.frames[1].cameraMove, 'Push-In');
  assert.equal(board.frames[3].shotType, 'ECU');
  assert.ok(board.lightingNodes.some((n) => n.kind === 'key'));
  assert.ok(board.lightingNodes.some((n) => n.kind === 'camera'));
  assert.ok(board.lightingNodes.some((n) => n.kind === 'practical'));
  assert.equal(board.timelineCues.length, 6);
  assert.ok(board.canvasItems.length >= 3);
});

test('parseTimeSegmentRange & formatSecondsCompact handle decimal and colon formats', () => {
  assert.deepEqual(parseTimeSegmentRange('0:04 – 0:06', 0, 5), { startSec: 4, endSec: 6 });
  assert.deepEqual(parseTimeSegmentRange('bad input', 6, 10), { startSec: 6, endSec: 10 });
  assert.equal(formatSecondsCompact(4), '0:04');
  assert.equal(formatSecondsCompact(16.5), '0:16.5');
});

test('kelvinToColorHex & generateThreeMinuteSetupChecklist reflect fixture state', () => {
  assert.equal(kelvinToColorHex(2700), '#F28C28');
  assert.equal(kelvinToColorHex(6500), '#2BB3C0');

  const board = createBlankProductionBoard('Solo Test');
  const checklist = generateThreeMinuteSetupChecklist(board.lightingNodes);
  assert.ok(checklist.length >= 3);
  assert.equal(checklist[0].stepNumber, 1);
  assert.match(checklist[0].label, /Cam|Camera/i);
});

test('findActiveAtSecond resolves matching storyboard frame and timeline cues', () => {
  const board = createStoryboardFromScript(createSixBeatScript());
  const atTwo = findActiveAtSecond(board, 2);
  assert.equal(atTwo.activeFrame?.beatIndex, 0);
  assert.equal(atTwo.activeCues[0]?.onScreenText, 'STOP SHOOTING 60FPS');

  const atTwenty = findActiveAtSecond(board, 20);
  assert.equal(atTwenty.activeFrame?.beatIndex, 3);
});

test('simplifyStrokePoints and sanitizeProductionBoardForSync enforce payload budgets', () => {
  const dense = Array.from({ length: 200 }, (_, i) => ({ x: i * 1, y: i * 1 }));
  const simplified = simplifyStrokePoints(dense, 10, 40);
  assert.ok(simplified.length <= 40);
  assert.deepEqual(simplified[0], { x: 0, y: 0 });
  assert.deepEqual(simplified[simplified.length - 1], { x: 199, y: 199 });

  const board = createStoryboardFromScript(createSixBeatScript());
  const sanitized = sanitizeProductionBoardForSync(board);
  assert.ok(estimateBoardPayloadBytes(sanitized) < BOARD_PAYLOAD_SAFE_MAX_BYTES);

  // Starter cards keep >= 80px horizontal gutter so Match Cut connector never overlaps Card 2
  assert.ok(board.canvasItems[1].x - (board.canvasItems[0].x + board.canvasItems[0].width) >= 80);
});

test('createCanvasCardsFromFrames creates 6 linked beat cards without overlaps', async () => {
  const { createCanvasCardsFromFrames } = await import('./storyboardUtils');
  const board = createStoryboardFromScript(createSixBeatScript());
  const res = createCanvasCardsFromFrames(board, 328);
  assert.equal(res.items.length, 6);
  assert.equal(res.connectors.length, 5);
  assert.equal(res.items[0].lane, 'hook');
  assert.equal(res.items[5].lane, 'payoff');
  assert.ok(res.items[1].x - (res.items[0].x + res.items[0].width) >= 80);
});

