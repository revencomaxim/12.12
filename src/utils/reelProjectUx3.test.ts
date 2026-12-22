import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyDeterministicInlineRewrite,
  buildDesktopHandoffUrl,
  computeProjectStageStatuses,
  deriveProjectBadgeLabel,
  extractFilmModeShots,
  parseProjectDeepLink,
  seedVisualShotsFromScript,
} from './reelProjectStages.ts';
import type { ScriptBlueprint } from '../types/script.ts';

function makeScript(overrides: Partial<ScriptBlueprint> = {}): ScriptBlueprint {
  return {
    id: 'script-ux3-1',
    dayNumber: 1,
    seriesTotal: 30,
    title: '3 Lighting Mistakes Killing Your Reels',
    subtitle: 'Contrarian lighting breakdown',
    category: 'Creator Growth',
    targetLength: '35s',
    goal: 'Show why overhead lighting flattens skin tones and how 1 window fixes it.',
    studioSetup: {
      framingAndLighting: 'Key window 45 deg, eye-level 35mm',
      bRollNeeded: 'Ceiling light toggle, side-by-side skin tone test',
    },
    timeline: [
      {
        id: 'beat-1',
        timeSegment: '0:00-0:04',
        section: 'Hook',
        visualCue: 'Close-up facing window',
        cameraAndFraming: 'Tight eye-level close-up, 35mm',
        spokenScript: 'Stop turning on your ceiling light before you hit record.',
        onScreenText: 'TURN OFF CEILING LIGHT',
      },
      {
        id: 'beat-2',
        timeSegment: '0:04-0:15',
        section: 'Proof',
        visualCue: 'Toggle overhead light off and step beside window',
        cameraAndFraming: 'Medium locked tripod shot',
        spokenScript: 'Watch what happens to skin contrast the second you rotate 45 degrees toward a window.',
        onScreenText: '45° WINDOW KEY',
      },
      {
        id: 'beat-3',
        timeSegment: '0:15-0:30',
        section: 'Payoff',
        visualCue: 'Side-by-side before and after frame',
        spokenScript: 'You do not need a 500 euro light to look cinematic. Just kill the overhead bulb.',
        onScreenText: 'SAVE THIS SETUP',
      },
    ],
    caption: 'Kill the overhead bulb.',
    createdAt: '2026-12-22T10:00:00.000Z',
    updatedAt: '2026-12-22T10:00:00.000Z',
    ...overrides,
  };
}

test('computeProjectStageStatuses marks completed, active, and upcoming stages accurately', () => {
  const autoActive = computeProjectStageStatuses({
    hasSourceIdea: true,
    hasScriptText: true,
    hasShots: false,
    hasEditOrPosted: false,
  });
  assert.deepEqual(autoActive, {
    idea: 'complete',
    script: 'complete',
    shots: 'active',
    edit: 'upcoming',
  });

  const nonLinearOverride = computeProjectStageStatuses({
    hasSourceIdea: true,
    hasScriptText: true,
    hasShots: true,
    hasEditOrPosted: false,
    activeStage: 'idea',
  });
  assert.deepEqual(nonLinearOverride, {
    idea: 'active',
    script: 'complete',
    shots: 'complete',
    edit: 'upcoming',
  });
});

test('deriveProjectBadgeLabel progresses Idea -> Script -> Shots -> Edit -> Posted', () => {
  assert.equal(
    deriveProjectBadgeLabel({ id: 's0', title: 'Blank', timeline: [], full_spoken_script: '' }),
    'Idea'
  );
  assert.equal(deriveProjectBadgeLabel(makeScript()), 'Script');
  assert.equal(deriveProjectBadgeLabel(makeScript(), { hasShots: true }), 'Shots');
  assert.equal(deriveProjectBadgeLabel(makeScript({ productionStage: 'edited' })), 'Edit');
  assert.equal(deriveProjectBadgeLabel(makeScript({ productionStage: 'posted' })), 'Posted');
});

test('buildDesktopHandoffUrl and parseProjectDeepLink round-trip cleanly', () => {
  const url = buildDesktopHandoffUrl('https://youtumax.com/', 'proj_abc-123');
  assert.equal(url, 'https://youtumax.com/app?project=proj_abc-123&stage=edit');

  const parsedFull = parseProjectDeepLink(url);
  assert.deepEqual(parsedFull, { projectId: 'proj_abc-123', stage: 'edit' });

  const parsedSearch = parseProjectDeepLink('?project=proj_abc-123&stage=shots');
  assert.deepEqual(parsedSearch, { projectId: 'proj_abc-123', stage: 'shots' });

  const parsedInvalidStage = parseProjectDeepLink('?project=proj_abc-123&stage=invalid');
  assert.deepEqual(parsedInvalidStage, { projectId: 'proj_abc-123', stage: null });
});

test('seedVisualShotsFromScript auto-seeds 9:16 shots from timeline and full_spoken_script fallback', () => {
  const script = makeScript();
  const seeded = seedVisualShotsFromScript(script);
  assert.equal(seeded.linkedScriptId, script.id);
  assert.equal(seeded.aspectRatio, '9:16');
  assert.equal(seeded.slides.length, 3);
  assert.match(seeded.slides[0].title, /Shot 1/);

  const filmShots = extractFilmModeShots(seeded, script);
  assert.equal(filmShots.length, 3);
  assert.equal(filmShots[0].spokenLine, script.timeline[0].spokenScript);
  assert.equal(filmShots[0].framingCue, script.timeline[0].cameraAndFraming);

  const fallbackScript = makeScript({
    id: 'script-fallback',
    timeline: [],
    full_spoken_script:
      'First sentence hooks the viewer. Second sentence adds tension. Third sentence gives proof. Fourth sentence delivers the twist. Fifth sentence wraps cleanly.',
  });
  const fallbackSeeded = seedVisualShotsFromScript(fallbackScript);
  assert.equal(fallbackSeeded.aspectRatio, '9:16');
  assert.ok(fallbackSeeded.slides.length >= 4 && fallbackSeeded.slides.length <= 6);
});

test('applyDeterministicInlineRewrite rewrites highlighted slices for punchier, shorter, and casual tones', () => {
  const shorter = applyDeterministicInlineRewrite(
    'Honestly I literally just really want to basically show you this very simple trick today.',
    'shorter'
  );
  assert.ok(shorter.length < 85);
  assert.ok(!/honestly|literally|basically/i.test(shorter));

  const casual = applyDeterministicInlineRewrite(
    'You do not need a studio because it is simple and we are ready.',
    'casual'
  );
  assert.match(casual, /don't/i);
  assert.match(casual, /it's/i);
  assert.match(casual, /we're/i);

  const punchier = applyDeterministicInlineRewrite(
    'I think that this really works for hooks',
    'punchier'
  );
  assert.equal(punchier, 'This works for hooks.');
});
