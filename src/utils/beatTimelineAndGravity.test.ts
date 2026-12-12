import assert from 'node:assert/strict';
import test from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { ScriptBlueprint, TimelineBeat } from '../types/script.ts';
import { analyzeScriptPacing } from './scriptUtils.ts';
import {
  BEAT_DRAG_THRESHOLD_PX,
  computeDropTargetIndex,
  computeResizeDurationFromDeltaPx,
  recalculateTimelineTimeSegments,
  reorderTimelineBeats,
  resizeTimelineBeatDuration,
} from './beatTimelineUtils.ts';
import {
  DEFAULT_GRAVITY_MASTER_PROMPT,
  GRAVITY_REFERENCE_SCRIPT_LEAD_IN,
  assembleGravityEditPrompt,
  computeGravityScriptSignature,
  formatGravityAiCutNotesMarkdown,
  getDefaultGravityPacingPreset,
  getDefaultGravityTimelineName,
} from './gravityPromptUtils.ts';
import { BeatTimelineBar } from '../components/BeatTimelineBar.tsx';
import { GravityEditPromptCard } from '../components/GravityEditPromptCard.tsx';
import { DEFAULT_PRODUCTION_SETTINGS } from './workflowUtils.ts';

function makeSampleBeats(): TimelineBeat[] {
  return [
    {
      id: 'b1',
      timeSegment: '0:00 – 0:04',
      section: 'Visual Hook',
      visualCue: 'Tight punch-in',
      onScreenText: 'STOP OVERLIGHTING',
      spokenScript: 'Your videos look flat because you light everything evenly.',
    },
    {
      id: 'b2',
      timeSegment: '0:04 – 0:10',
      section: 'Step 1',
      visualCue: 'Side window light',
      onScreenText: 'KILL OVERHEADS',
      spokenScript: 'Turn off every overhead ceiling light before hitting record so shadows shape your face naturally.',
    },
    {
      id: 'b3',
      timeSegment: '0:10 – 0:16',
      section: 'CTA',
      visualCue: 'Talking head close-up',
      onScreenText: 'SAVE THIS',
      spokenScript: '',
    },
  ];
}

function makeSampleScript(overrides?: Partial<ScriptBlueprint>): ScriptBlueprint {
  return {
    id: 'script-gravity-1',
    dayNumber: 1,
    seriesTotal: 30,
    title: 'Why Your Talking Head Looks Flat',
    subtitle: 'Lighting contrast breakdown',
    category: 'Filmmaking',
    targetLength: '~40 seconds',
    goal: 'Teach shadow contrast',
    studioSetup: { framingAndLighting: 'Side key light', bRollNeeded: 'Before/after clip' },
    timeline: makeSampleBeats(),
    caption: 'Test caption',
    createdAt: '2026-12-10T00:00:00.000Z',
    updatedAt: '2026-12-10T00:00:00.000Z',
    ...overrides,
  };
}

test('BEAT_DRAG_THRESHOLD_PX is 5px and drop target calculation maps pointer X cleanly', () => {
  assert.equal(BEAT_DRAG_THRESHOLD_PX, 5);
  const rects = [
    { left: 0, width: 100 },
    { left: 104, width: 120 },
    { left: 228, width: 80 },
  ];
  assert.equal(computeDropTargetIndex(20, rects, 2), 0);
  assert.equal(computeDropTargetIndex(150, rects, 0), 1);
  assert.equal(computeDropTargetIndex(290, rects, 0), 2);
});

test('reorderTimelineBeats reorders beats immutably and recalculates cumulative timestamps', () => {
  const beats = makeSampleBeats();
  const reordered = reorderTimelineBeats(beats, 2, 0);
  assert.deepEqual(
    reordered.map((b) => b.id),
    ['b3', 'b1', 'b2']
  );
  // Original durations: b3=6s, b1=4s, b2=6s -> 0:00–0:06, 0:06–0:10, 0:10–0:16
  assert.equal(reordered[0].timeSegment, '0:00 – 0:06');
  assert.equal(reordered[1].timeSegment, '0:06 – 0:10');
  assert.equal(reordered[2].timeSegment, '0:10 – 0:16');
  // Original array untouched
  assert.equal(beats[0].id, 'b1');
});

test('resizeTimelineBeatDuration clamps to >= 1s, updates cumulative timestamps, and updates analyzeScriptPacing total', () => {
  const script = makeSampleScript();
  const resized = resizeTimelineBeatDuration(script.timeline, 'b1', 9);
  assert.equal(resized[0].targetDurationSeconds, 9);
  assert.equal(resized[0].timeSegment, '0:00 – 0:09');
  assert.equal(resized[1].timeSegment, '0:09 – 0:15');
  assert.equal(resized[2].timeSegment, '0:15 – 0:21');

  const clampedMin = resizeTimelineBeatDuration(resized, 'b1', 0);
  assert.equal(clampedMin[0].targetDurationSeconds, 1);
  assert.equal(clampedMin[0].timeSegment, '0:00 – 0:01');

  const pace = analyzeScriptPacing({ ...script, timeline: resized });
  assert.equal(pace.beats[0].estimatedSeconds, 9);
  assert.equal(pace.beats[0].allocatedSeconds, 9);
  assert.equal(
    pace.totalEstimatedSeconds,
    pace.beats.reduce((sum, b) => sum + b.estimatedSeconds, 0)
  );
});

test('computeResizeDurationFromDeltaPx returns whole seconds with minimum 1s', () => {
  assert.equal(computeResizeDurationFromDeltaPx(4, 30, 15), 6);
  assert.equal(computeResizeDurationFromDeltaPx(4, -200, 15), 1);
  assert.equal(computeResizeDurationFromDeltaPx(0, 15, 15), 1);
});

test('recalculateTimelineTimeSegments respects explicit targetDurationSeconds', () => {
  const beats = makeSampleBeats().map((b, i) =>
    i === 1 ? { ...b, targetDurationSeconds: 12 } : b
  );
  const recalculated = recalculateTimelineTimeSegments(beats);
  assert.equal(recalculated[0].timeSegment, '0:00 – 0:04');
  assert.equal(recalculated[1].timeSegment, '0:04 – 0:16');
  assert.equal(recalculated[2].timeSegment, '0:16 – 0:22');
});

test('BeatTimelineBar renders zero-second beats with clean minimum width and right-edge resize handles', () => {
  const script = makeSampleScript();
  const pace = analyzeScriptPacing(script);
  assert.equal(pace.beats[2].estimatedSeconds, 0);

  const html = renderToStaticMarkup(
    React.createElement(BeatTimelineBar, {
      beats: pace.beats,
      rawTimeline: script.timeline,
      targetSeconds: pace.targetSeconds,
      totalEstimatedSeconds: pace.totalEstimatedSeconds,
      focusedBeatId: 'b1',
      onFocusBeat: () => {},
      onReorderBeats: () => {},
      onResizeBeatDuration: () => {},
    })
  );
  assert.ok(html.includes('data-testid="pace-segment-b3"'));
  assert.ok(html.includes('min-width:58px'));
  assert.ok(html.includes('data-testid="pace-resize-handle-b3"'));
  assert.ok(html.includes('cursor-col-resize'));
});

test('Gravity Edit Prompt defaults, verbatim reference script merge, live reorder sync, and out-of-sync signature', () => {
  assert.equal(getDefaultGravityPacingPreset(45), 'fast_short_form');
  assert.equal(getDefaultGravityPacingPreset(89), 'fast_short_form');
  assert.equal(getDefaultGravityPacingPreset(90), 'warm_conversational');
  assert.equal(getDefaultGravityPacingPreset(180), 'warm_conversational');
  assert.equal(
    getDefaultGravityTimelineName('My Raw Video'),
    'Create a new project with a new timeline named "My Raw Video"'
  );

  assert.ok(DEFAULT_GRAVITY_MASTER_PROMPT.includes('SCOPE BOUNDARY:'));
  assert.ok(DEFAULT_GRAVITY_MASTER_PROMPT.includes('STEP 1: SCRIPT ALIGNMENT & TAKE SELECTION'));
  assert.ok(DEFAULT_GRAVITY_MASTER_PROMPT.includes('STEP 4: CLEAN AUDIO POLISH'));
  assert.ok(DEFAULT_GRAVITY_MASTER_PROMPT.includes('Voice Isolation'));

  const script = makeSampleScript({
    gravitySession: {
      footageFileName: 'C0042.MP4',
      resolutionPreset: '4K 9:16',
    },
  });

  const merged = assembleGravityEditPrompt({
    script,
    effectiveTotalSeconds: 40,
  });

  assert.ok(
    merged.includes('- **Source Footage File:** Find and import "C0042.MP4" from my PC')
  );
  assert.ok(
    merged.includes(
      '- **Timeline Name:** Create a new project with a new timeline named "Why Your Talking Head Looks Flat"'
    )
  );
  assert.ok(merged.includes('- **Target Pacing:** Fast Short-Form (0.10s dead air)'));
  assert.ok(merged.includes('- **Base Resolution / Framing:** 4K 9:16'));
  assert.ok(merged.includes(GRAVITY_REFERENCE_SCRIPT_LEAD_IN));
  assert.ok(merged.includes('Your videos look flat because you light everything evenly.'));
  assert.ok(
    merged.includes(
      'Turn off every overhead ceiling light before hitting record so shadows shape your face naturally.'
    )
  );

  // Reordering beats updates prompt order & invalidates signature
  const sigBefore = computeGravityScriptSignature(script);
  const reorderedScript: ScriptBlueprint = {
    ...script,
    timeline: reorderTimelineBeats(script.timeline, 1, 0),
  };
  const sigAfter = computeGravityScriptSignature(reorderedScript);
  assert.notEqual(sigBefore, sigAfter);

  const reorderedPrompt = assembleGravityEditPrompt({
    script: reorderedScript,
    effectiveTotalSeconds: 40,
  });
  const step1Pos = reorderedPrompt.indexOf('[Beat 1 · Step 1');
  const hookPos = reorderedPrompt.indexOf('[Beat 2 · Visual Hook');
  assert.ok(step1Pos > 0 && hookPos > step1Pos);

  // Appending AI Cut Notes preserves verbatim Reference Script untouched
  const aiMarkdown = formatGravityAiCutNotesMarkdown({
    rhythmOverview: 'Alternate 100% and 115% every 4 seconds.',
    beats: [
      {
        beatNumber: 1,
        beatTitle: 'Visual Hook',
        framingPlan: 'Start 100%, punch in 116% on key claim.',
        punchInPhrases: ['light everything evenly'],
        transitionAndPacingCue: 'Cut dead air at 0.10s.',
        retakeWatchZone: 'Watch opening breath.',
      },
    ],
  });

  const withAiNotes = assembleGravityEditPrompt({
    script: {
      ...script,
      gravityAiCutNotes: {
        markdown: aiMarkdown,
        generatedAt: '2026-12-10T00:00:00.000Z',
        scriptSignature: sigBefore,
        pacingPreset: 'fast_short_form',
        resolutionPreset: '4K 9:16',
      },
    },
    effectiveTotalSeconds: 40,
  });
  assert.ok(withAiNotes.includes('# AI BEAT-BY-BEAT CUT & PUNCH-IN PLAN'));
  assert.ok(
    withAiNotes.indexOf('# REFERENCE SCRIPT') <
      withAiNotes.indexOf('# AI BEAT-BY-BEAT CUT & PUNCH-IN PLAN')
  );
  assert.ok(withAiNotes.includes(GRAVITY_REFERENCE_SCRIPT_LEAD_IN));
});

test('GravityEditPromptCard renders collapsible header, copy button, out-of-sync indicator, and live preview', () => {
  const script = makeSampleScript({
    gravityAiCutNotes: {
      markdown: '# AI BEAT-BY-BEAT CUT & PUNCH-IN PLAN\n- Beat 1 plan',
      generatedAt: '2026-12-10T00:00:00.000Z',
      scriptSignature: 'stale-signature',
      pacingPreset: 'fast_short_form',
      resolutionPreset: '1080p 9:16',
    },
  });

  const html = renderToStaticMarkup(
    React.createElement(GravityEditPromptCard, {
      script,
      effectiveTotalSeconds: 40,
      productionSettings: DEFAULT_PRODUCTION_SETTINGS,
      onUpdateScript: () => {},
    })
  );

  assert.ok(html.includes('DaVinci Resolve · Gravity Edit Prompt'));
  assert.ok(html.includes('Copy Gravity Prompt'));
  assert.ok(html.includes('Edit Master Prompt'));
  assert.ok(html.includes('Out of sync — Regenerate'));
  assert.ok(html.includes('data-testid="gravity-merged-prompt-preview"'));
  assert.ok(html.includes(GRAVITY_REFERENCE_SCRIPT_LEAD_IN));
});
