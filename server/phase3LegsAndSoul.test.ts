import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import type { AddressInfo } from 'node:net';
import {
  buildAutonomousProductionPack,
  diagnoseCreatorSoul,
  formatIsoDateKeyOffset,
} from '../src/utils/creativeDirectorEngine.ts';
import { createDirectorSoulRouter } from '../src/routes/directorSoulRoutes.ts';
import type {
  CalendarPlanItem,
  IdeaNote,
  ScriptBlueprint,
} from '../src/types/script.ts';
import type { AuthRequest } from '../src/middleware/auth.ts';
import type { CreatorBrainContext } from './creatorBrain.ts';

function makeScript(overrides: Partial<ScriptBlueprint> = {}): ScriptBlueprint {
  return {
    id: overrides.id || 'script-1',
    dayNumber: 1,
    seriesTotal: 30,
    title: overrides.title || 'Sample Script',
    subtitle: 'Sub',
    category: 'Growth',
    targetLength: '45s',
    goal: 'Retention',
    caption: 'Sample caption',
    productionFormat: overrides.productionFormat || 'talking_head',
    timeline: [],
    studioSetup: { framingAndLighting: 'Key light', bRollNeeded: 'None' },
    productionStage: overrides.productionStage || 'scripted',
    createdAt: overrides.createdAt || '2026-12-18T12:00:00.000Z',
    updatedAt: overrides.updatedAt || '2026-12-18T12:00:00.000Z',
    ...overrides,
  };
}

function makeNote(overrides: Partial<IdeaNote> = {}): IdeaNote {
  return {
    id: overrides.id || 'note-1',
    title: overrides.title || 'Why 80% of Reels lose viewers in second 2',
    content: overrides.content || 'Show the end result frame before speaking a word.',
    category: 'hook',
    status: 'inbox',
    priority: overrides.priority || 'important',
    pinned: false,
    remindAt: null,
    snoozeCount: 0,
    createdAt: '2026-12-18T10:00:00.000Z',
    updatedAt: '2026-12-18T10:00:00.000Z',
    ...overrides,
  };
}

const WEEK_KEYS = [
  '2026-12-14',
  '2026-12-15',
  '2026-12-16',
  '2026-12-17',
  '2026-12-18',
  '2026-12-19',
  '2026-12-20',
];

test('Phase 3 Soul Engine: detects no_scripts, unlogged_results, and 3-consecutive format fatigue with 3 actionable moves', () => {
  // 1. Empty scripts + saved Idea Note
  const emptyDiag = diagnoseCreatorSoul({
    scripts: [],
    notes: [makeNote({ id: 'n-urgent', title: '3 Lighting Tricks', priority: 'important' })],
    calendarTasks: [],
    weekDateKeys: WEEK_KEYS,
    weeklyPostTarget: 3,
    niche: 'Filmmaking',
  });
  assert.equal(emptyDiag.bottleneck, 'no_scripts');
  assert.equal(emptyDiag.battlePlan.length, 3);
  assert.equal(emptyDiag.battlePlan[0].kind, 'turn_idea_into_pack');
  assert.equal(emptyDiag.battlePlan[0].noteId, 'n-urgent');

  // 2. Posted video missing results -> unlogged_results takes top priority
  const unloggedDiag = diagnoseCreatorSoul({
    scripts: [
      makeScript({
        id: 's-posted',
        title: 'My Lighting Breakdown',
        productionStage: 'posted',
      }),
    ],
    notes: [],
    calendarTasks: [],
    weekDateKeys: WEEK_KEYS,
    weeklyPostTarget: 3,
  });
  assert.equal(unloggedDiag.bottleneck, 'unlogged_results');
  assert.equal(unloggedDiag.battlePlan[0].kind, 'log_results');
  assert.equal(unloggedDiag.battlePlan[0].scriptId, 's-posted');

  // 3. Three consecutive talking_head drafts already scheduled -> flags format fatigue
  const scheduledTasks: CalendarPlanItem[] = [
    {
      id: 't1',
      dateKey: '2026-12-19',
      title: 'Post: One',
      category: 'post',
      priority: 'important',
      completed: false,
      linkedScriptId: 's1',
      createdAt: '2026-12-18T00:00:00.000Z',
      updatedAt: '2026-12-18T00:00:00.000Z',
    },
    {
      id: 't2',
      dateKey: '2026-12-19',
      title: 'Post: Two',
      category: 'post',
      priority: 'important',
      completed: false,
      linkedScriptId: 's2',
      createdAt: '2026-12-18T00:00:00.000Z',
      updatedAt: '2026-12-18T00:00:00.000Z',
    },
    {
      id: 't3',
      dateKey: '2026-12-20',
      title: 'Post: Three',
      category: 'post',
      priority: 'important',
      completed: false,
      linkedScriptId: 's3',
      createdAt: '2026-12-18T00:00:00.000Z',
      updatedAt: '2026-12-18T00:00:00.000Z',
    },
  ];
  const fatigueDiag = diagnoseCreatorSoul({
    scripts: [
      makeScript({ id: 's1', productionFormat: 'talking_head', updatedAt: '2026-12-19T03:00:00.000Z' }),
      makeScript({ id: 's2', productionFormat: 'talking_head', updatedAt: '2026-12-19T02:00:00.000Z' }),
      makeScript({ id: 's3', productionFormat: 'talking_head', updatedAt: '2026-12-19T01:00:00.000Z' }),
    ],
    notes: [],
    calendarTasks: scheduledTasks,
    weekDateKeys: WEEK_KEYS,
    weeklyPostTarget: 3,
  });
  assert.equal(fatigueDiag.formatMix.fatigue.hasFatigue, true);
  assert.equal(fatigueDiag.formatMix.fatigue.consecutiveCount, 3);
  assert.equal(fatigueDiag.formatMix.fatigue.recommendedContrastFormat, 'voiceover_broll');
  assert.equal(fatigueDiag.bottleneck, 'hook_fatigue');
  assert.ok(fatigueDiag.battlePlan.some((m) => m.kind === 'run_format_pivot'));
});

test('Phase 3 Legs Pack Builder: atomically generates 4-beat script + 3 linked Film/Edit/Post calendar blocks', () => {
  assert.throws(() =>
    buildAutonomousProductionPack({
      topic: '   ',
      startDateKey: '2026-12-19',
    })
  );

  assert.equal(formatIsoDateKeyOffset('2026-12-30', 3), '2027-01-02');

  const pack = buildAutonomousProductionPack({
    topic: '3 framing mistakes ruining your hooks',
    niche: 'AI & Tech',
    format: 'voiceover_broll',
    topWinningRule: 'Open with visual proof inside 2 seconds',
    topGuardrail: 'Avoid slow 5-second greetings',
    topVoiceHabit: 'Use crisp short sentences under 12 words',
    startDateKey: '2026-12-19',
    existingScriptsCount: 4,
    idSeed: 'testpack1',
  });

  assert.equal(pack.script.id, 'pack-testpack1');
  assert.equal(pack.script.dayNumber, 5);
  assert.equal(pack.script.productionFormat, 'voiceover_broll');
  assert.equal(pack.script.timeline.length, 4);
  assert.ok(pack.script.timeline[0].deliveryNote?.includes('Open with visual proof'));
  assert.equal(pack.appliedRules.length, 3);

  assert.equal(pack.calendarTasks.length, 3);
  assert.deepEqual(
    pack.calendarTasks.map((t) => [t.category, t.dateKey, t.linkedScriptId]),
    [
      ['film', '2026-12-19', 'pack-testpack1'],
      ['edit', '2026-12-20', 'pack-testpack1'],
      ['post', '2026-12-21', 'pack-testpack1'],
    ]
  );

  // Silent cinematic format leaves spokenScript empty
  const silentPack = buildAutonomousProductionPack({
    topic: 'Golden hour coffee pour',
    format: 'cinematic_visual',
    startDateKey: '2026-12-19',
    idSeed: 'silent1',
  });
  assert.equal(silentPack.script.full_spoken_script, '');
  assert.equal(silentPack.script.format, 'cinematic_shot_list');
});

test('Phase 3 API Routes: GET /api/director/pulse and POST /api/director/execute-pack with Brain taboo enforcement', async () => {
  const fakeBrainCtx = {
    userId: 'user-p3',
    profileId: 'profile-primary',
    dna: {
      primaryNiche: 'Indie Filmmaking',
      targetAudience: 'Solo creators',
      tabooWords: ['synergy', 'hustle'],
      wpm: 150,
    },
  } as unknown as CreatorBrainContext;

  const router = createDirectorSoulRouter({
    authMiddleware: async (req, _res, next) => {
      (req as AuthRequest).verifiedActor = {
        kind: 'supabase',
        id: 'user-p3',
        isAdmin: false,
      };
      next();
    },
    buildBrainContextImpl: async () => fakeBrainCtx,
    listPerformanceRulesImpl: async () => [
      {
        id: 'rule-win-1',
        category: 'winning_pattern',
        fact_text: 'Lead with side-by-side color grade reveal',
        confidence: 0.9,
      } as any,
      {
        id: 'rule-flop-1',
        category: 'flop_guardrail',
        fact_text: 'Skip slow tripod setup shots',
        confidence: 0.85,
      } as any,
    ],
    listPlaybookImpl: async () => ({
      ok: true,
      rules: [],
      exemplars: [{ id: 'ex-1' } as any, { id: 'ex-2' } as any],
      stats: { totalRules: 0, totalExemplars: 2, rulesAppliedCount: 0 },
    }),
    listVoiceStyleRulesImpl: async () => [
      {
        id: 'vh-1',
        ruleText: 'Speak conversationally in short punchy beats',
        confidence: 0.88,
      } as any,
    ],
  });

  const app = express();
  app.use(express.json());
  app.use(router);

  const server = await new Promise<ReturnType<typeof app.listen>>((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

  try {
    // 1. GET /api/director/pulse
    const pulseRes = await fetch(`${baseUrl}/api/director/pulse?profileId=profile-primary`);
    assert.equal(pulseRes.status, 200);
    const pulseJson = (await pulseRes.json()) as any;
    assert.equal(pulseJson.ok, true);
    assert.equal(pulseJson.briefing.activeRulesCount, 3);
    assert.equal(pulseJson.briefing.goldenExemplarsCount, 2);
    assert.equal(pulseJson.briefing.topWinningRule, 'Lead with side-by-side color grade reveal');
    assert.equal(pulseJson.briefing.nicheLabel, 'Indie Filmmaking');

    // 2. POST /api/director/execute-pack — empty topic -> 400
    const badRes = await fetch(`${baseUrl}/api/director/execute-pack`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ topic: '   ' }),
    });
    assert.equal(badRes.status, 400);

    // 3. POST /api/director/execute-pack — valid topic with taboo word stripped by Brain Policy
    const execRes = await fetch(`${baseUrl}/api/director/execute-pack`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        profileId: 'profile-primary',
        topic: 'Stop chasing hustle and fix your lighting',
        format: 'hybrid',
        startDateKey: '2026-12-19',
      }),
    });
    assert.equal(execRes.status, 200);
    const execJson = (await execRes.json()) as any;
    assert.equal(execJson.ok, true);
    assert.equal(execJson.script.timeline.length, 4);
    assert.equal(execJson.calendarTasks.length, 3);
    assert.ok(execJson.tabooHitsRemoved.includes('hustle'));
    assert.equal(execJson.script.title.toLowerCase().includes('hustle'), false);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});
