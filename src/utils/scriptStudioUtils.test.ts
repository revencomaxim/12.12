import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BEAT_QUICK_REWRITE_PRESETS,
  buildCreativeBriefSummaryItems,
  compileTeleprompterBlocks,
  computeBeatWordCount,
  formatFullSpokenCopyText,
  formatReferenceBlueprintBadge,
} from './scriptStudioUtils.ts';
import type { ScriptBlueprint } from '../types/script';

test('compileTeleprompterBlocks extracts spoken beats and falls back to full_spoken_script', () => {
  const blocks = compileTeleprompterBlocks([
    {
      id: 'b1',
      timeSegment: '0:00–0:04',
      section: 'Hook',
      visualCue: 'Camera A',
      onScreenText: 'STOP DOING THIS',
      spokenScript: 'Stop editing reels for four hours.',
      deliveryNote: '[lean in]',
    },
    {
      id: 'b2',
      timeSegment: '0:04–0:10',
      section: 'Silent Cutaway',
      visualCue: 'B-roll only',
      onScreenText: '',
      spokenScript: '',
    },
    {
      id: 'b3',
      timeSegment: '0:10–0:18',
      section: 'Core',
      visualCue: 'Desk shot',
      onScreenText: '',
      spokenScript: 'Batch five hooks before noon.',
    },
  ]);

  assert.equal(blocks.length, 2);
  assert.equal(blocks[0].section, 'Hook');
  assert.equal(blocks[0].deliveryNote, '[lean in]');
  assert.equal(
    formatFullSpokenCopyText(
      [
        {
          id: 'b1',
          timeSegment: '0:00–0:04',
          section: 'Hook',
          visualCue: '',
          onScreenText: '',
          spokenScript: 'First line.',
        },
        {
          id: 'b2',
          timeSegment: '0:04–0:08',
          section: 'Body',
          visualCue: '',
          onScreenText: '',
          spokenScript: 'Second line.',
        },
      ],
      ''
    ),
    'First line.\n\nSecond line.'
  );

  const fallback = compileTeleprompterBlocks([], 'Solo spoken draft line.');
  assert.equal(fallback.length, 1);
  assert.equal(fallback[0].spokenText, 'Solo spoken draft line.');
});

test('buildCreativeBriefSummaryItems maps brief answers cleanly and skips empty entries', () => {
  const items = buildCreativeBriefSummaryItems({
    mode: 'adapt_reference',
    answers: {
      subject: 'Batching 5 hooks on Monday',
      video_goal: 'Position / Show Expertise',
      personal_proof: '',
      custom_angle: ['Calm desk setup', 'Zero hype'],
    },
    targetDurationSec: 35,
    generatedAt: '2026-12-15T00:00:00.000Z',
  });

  assert.equal(items.length, 3);
  assert.deepEqual(items[0], {
    key: 'subject',
    label: 'Topic & Angle',
    value: 'Batching 5 hooks on Monday',
  });
  assert.deepEqual(items[1], {
    key: 'video_goal',
    label: 'Video Goal',
    value: 'Position / Show Expertise',
  });
  assert.deepEqual(items[2], {
    key: 'custom_angle',
    label: 'Custom Angle',
    value: 'Calm desk setup, Zero hype',
  });
});

test('BEAT_QUICK_REWRITE_PRESETS includes Punchier, Shorter, More Raw / Honest, and Custom', () => {
  const labels = BEAT_QUICK_REWRITE_PRESETS.map((p) => p.label);
  assert.deepEqual(labels, ['Punchier', 'Shorter', 'More Raw / Honest', 'Custom...']);
  assert.ok(BEAT_QUICK_REWRITE_PRESETS[0].instruction.length > 10);
  assert.equal(BEAT_QUICK_REWRITE_PRESETS[3].instruction, '');
});

test('computeBeatWordCount and formatReferenceBlueprintBadge handle empty and populated values', () => {
  assert.equal(
    computeBeatWordCount({
      id: '1',
      timeSegment: '0-3s',
      section: 'Hook',
      visualCue: '',
      onScreenText: '',
      spokenScript: 'One   two three four.',
    }),
    4
  );

  const mockScript = {
    creativeBrief: {
      mode: 'adapt_reference',
      referenceReel: { creatorHandle: '@aliabdaal' },
      answers: { subject: 'Batching' },
      targetDurationSec: 35,
      generatedAt: '2026-12-15T00:00:00.000Z',
    },
  } as unknown as ScriptBlueprint;
  assert.equal(formatReferenceBlueprintBadge(mockScript), 'Adapted from @aliabdaal');
  assert.equal(formatReferenceBlueprintBadge(null), null);
});
