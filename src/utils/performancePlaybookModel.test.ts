import test from 'node:test';
import assert from 'node:assert/strict';
import type { ScriptBlueprint } from '../types/script';
import {
  classifyScriptHookPattern,
  computePerformancePlaybookAnalytics,
  formatCompactMetric,
  getScriptFormatLabel,
} from './performancePlaybookModel';

function makeScript(
  overrides: Partial<ScriptBlueprint> & { id: string; title: string; hookText?: string }
): ScriptBlueprint {
  const { hookText, ...rest } = overrides;
  return {
    dayNumber: 1,
    seriesTotal: 1,
    subtitle: '',
    category: 'Growth',
    targetLength: '45s',
    goal: 'Views',
    studioSetup: { framingAndLighting: 'Eye level, soft key', bRollNeeded: 'None' },
    timeline: [
      {
        id: `${overrides.id}-b1`,
        timeSegment: '0-3s',
        section: 'Hook',
        spokenScript: hookText ?? 'Most creators get hooks backwards.',
        visualCue: 'Direct to camera',
        onScreenText: '',
      },
    ],
    caption: '',
    createdAt: '2026-12-18T10:00:00.000Z',
    updatedAt: '2026-12-18T10:00:00.000Z',
    ...rest,
  };
}

test('classifyScriptHookPattern detects contrarian, mistake, framework, story, question, and curiosity hooks', () => {
  assert.equal(
    classifyScriptHookPattern(
      makeScript({ id: '1', title: 'A', hookText: 'Stop making this editing mistake on Reels.' })
    ),
    'Mistake / Warning'
  );
  assert.equal(
    classifyScriptHookPattern(
      makeScript({
        id: '2',
        title: 'B',
        hookText: 'Unpopular opinion: posting every day is hurting your reach.',
      })
    ),
    'Contrarian Take'
  );
  assert.equal(
    classifyScriptHookPattern(
      makeScript({
        id: '3',
        title: 'C',
        hookText: 'Here is my 3 steps framework to double saves.',
      })
    ),
    'How-To / Framework'
  );
  assert.equal(
    classifyScriptHookPattern(
      makeScript({
        id: '4',
        title: 'D',
        hookText: 'I tested 14 hooks last week and one beat the rest by 4x.',
      })
    ),
    'Story / Proof'
  );
  assert.equal(
    classifyScriptHookPattern(
      makeScript({
        id: '5',
        title: 'E',
        hookText: 'Why do your best Reels stall at 800 views?',
      })
    ),
    'Direct Question'
  );
  assert.equal(
    classifyScriptHookPattern(
      makeScript({
        id: '6',
        title: 'F',
        hookText: 'Watch what happens in the first two seconds of this clip.',
      })
    ),
    'Curiosity Gap'
  );
});

test('computePerformancePlaybookAnalytics ranks winning hooks and formats and surfaces pending check-ins', () => {
  const scripts: ScriptBlueprint[] = [
    makeScript({
      id: 's1',
      title: 'Contrarian Banger',
      hookText: 'Everyone thinks daily posting grows accounts — here is the truth about reach.',
      productionFormat: 'talking_head',
      productionStage: 'posted',
      performanceLog: {
        outcome: 'banger',
        views: 80000,
        saves: 2400,
        shares: 610,
        followersGained: 420,
        lesson: 'Sharp contrarian opener held 72% past 3s',
        loggedAt: '2026-12-18T12:00:00.000Z',
      },
    }),
    makeScript({
      id: 's2',
      title: 'Question Flop',
      hookText: 'Have you tried batch filming on Sundays?',
      productionFormat: 'voiceover_broll',
      productionStage: 'posted',
      performanceLog: {
        outcome: 'flop',
        views: 4000,
        saves: 40,
        shares: 5,
        followersGained: 6,
        lesson: 'Opening felt too slow and generic',
        loggedAt: '2026-12-17T12:00:00.000Z',
      },
    }),
    makeScript({
      id: 's3',
      title: 'Posted Awaiting Results',
      productionStage: 'posted',
      updatedAt: '2026-12-18T14:00:00.000Z',
    }),
    makeScript({
      id: 's4',
      title: 'Draft Script',
      productionStage: 'scripted',
      updatedAt: '2026-12-18T15:00:00.000Z',
    }),
  ];

  const analytics = computePerformancePlaybookAnalytics(scripts);
  assert.equal(analytics.loggedCount, 2);
  assert.equal(analytics.breakoutCount, 1);
  assert.equal(analytics.flopCount, 1);
  assert.equal(analytics.breakoutRatePct, 50);
  assert.equal(analytics.avgViews, 42000);
  assert.equal(analytics.totalFollowers, 426);
  assert.equal(analytics.totalSaves, 2440);
  assert.equal(analytics.hookLeaderboard[0].pattern, 'Contrarian Take');
  assert.equal(analytics.hookLeaderboard[0].breakoutRatePct, 100);
  assert.equal(analytics.formatLeaderboard[0].formatLabel, 'Talking Head');
  assert.equal(analytics.topBreakouts.length, 1);
  assert.equal(analytics.recentGuardrails.length, 1);
  assert.equal(analytics.pendingCheckinScripts[0].id, 's3');
  assert.ok(analytics.synthesizedTakeaways.length >= 2);
});

test('formatCompactMetric and getScriptFormatLabel format cleanly', () => {
  assert.equal(formatCompactMetric(950), '950');
  assert.equal(formatCompactMetric(48000), '48K');
  assert.equal(formatCompactMetric(1_250_000), '1.3M');
  assert.equal(
    getScriptFormatLabel(makeScript({ id: 'x', title: 'X', productionFormat: 'voiceover_broll' })),
    'Voiceover + B-Roll'
  );
  assert.equal(
    getScriptFormatLabel(makeScript({ id: 'y', title: 'Y', format: 'cinematic_shot_list' })),
    'Cinematic Visual'
  );
});
