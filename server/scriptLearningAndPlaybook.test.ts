import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  computeScriptEditDiff,
  distillRulesFromScriptEdits,
  shouldSkipEditDistillation,
} from './scriptLearningService.ts';
import {
  deleteScriptPlaybookItem,
  evaluateGoldenExemplarQualification,
  getScriptLearningContext,
  listScriptPlaybook,
  MAX_ACTIVE_RULES_PER_PROFILE,
  MAX_EXEMPLAR_CONTEXT_TOKENS,
  MAX_GOLDEN_EXEMPLARS_PER_PROFILE,
  MAX_RETRIEVED_EXEMPLARS,
  MAX_RETRIEVED_RULES,
  recordAppliedRulesFeedback,
  recordScriptOutcomeMemory,
  togglePinGoldenExemplar,
  updateScriptPlaybookItem,
  upsertGoldenExemplar,
  upsertPlaybookRule,
} from './scriptPlaybookService.ts';
import { generateScriptFromBrief } from './scriptBriefService.ts';
import { listActiveEpisodicMemories } from '../src/services/brain/agentMemoryService.ts';
import { TIER_2_CREATIVE_MODEL } from '../src/services/aiRouter.ts';

interface MemoryRow {
  id: string;
  user_id: string;
  profile_id: string;
  category: string;
  fact_key: string;
  fact_text: string;
  confidence: number;
  source_thread_id: string | null;
  expires_at: string | null;
  dismissed_at: string | null;
  created_at: string;
  updated_at: string;
}

function createInMemoryPlaybookSupabase() {
  const rows: MemoryRow[] = [];
  let seq = 1;

  const makeBuilder = (table: string) => {
    const filters: Array<(r: MemoryRow) => boolean> = [];
    let orderSpec: { col: keyof MemoryRow; asc: boolean } | null = null;
    let limitCount: number | null = null;
    let mode: 'select' | 'update' | 'delete' | 'upsert' = 'select';
    let updatePatch: Partial<MemoryRow> | null = null;
    let upsertPayload: Array<Partial<MemoryRow>> | null = null;

    const execute = async (): Promise<{ data: unknown; error: null }> => {
      if (table !== 'agent_episodic_memories') {
        return { data: [], error: null };
      }
      if (mode === 'upsert' && upsertPayload) {
        const returned: MemoryRow[] = [];
        for (const item of upsertPayload) {
          const existingIdx = rows.findIndex(
            (r) =>
              r.user_id === item.user_id &&
              r.profile_id === item.profile_id &&
              r.fact_key === item.fact_key
          );
          if (existingIdx >= 0) {
            rows[existingIdx] = {
              ...rows[existingIdx],
              ...item,
              id: rows[existingIdx].id,
            } as MemoryRow;
            returned.push({ ...rows[existingIdx] });
          } else {
            const created: MemoryRow = {
              id: `mem-${seq++}`,
              user_id: String(item.user_id || ''),
              profile_id: String(item.profile_id || 'default'),
              category: String(item.category || 'script_rule'),
              fact_key: String(item.fact_key || `key-${seq}`),
              fact_text: String(item.fact_text || ''),
              confidence: Number(item.confidence ?? 0.7),
              source_thread_id: item.source_thread_id ?? null,
              expires_at: item.expires_at ?? null,
              dismissed_at: item.dismissed_at ?? null,
              created_at: String(item.created_at || new Date().toISOString()),
              updated_at: String(item.updated_at || new Date().toISOString()),
            };
            rows.push(created);
            returned.push({ ...created });
          }
        }
        return { data: returned, error: null };
      }

      if (mode === 'update' && updatePatch) {
        const matched: MemoryRow[] = [];
        for (let i = 0; i < rows.length; i += 1) {
          if (filters.every((fn) => fn(rows[i]))) {
            rows[i] = { ...rows[i], ...updatePatch };
            matched.push({ ...rows[i] });
          }
        }
        return { data: matched, error: null };
      }

      if (mode === 'delete') {
        const kept: MemoryRow[] = [];
        const deleted: MemoryRow[] = [];
        for (const r of rows) {
          if (filters.every((fn) => fn(r))) {
            deleted.push(r);
          } else {
            kept.push(r);
          }
        }
        rows.length = 0;
        rows.push(...kept);
        return { data: deleted, error: null };
      }

      let out = rows.filter((r) => filters.every((fn) => fn(r))).map((r) => ({ ...r }));
      if (orderSpec) {
        const { col, asc } = orderSpec;
        out.sort((a, b) => {
          const av = a[col];
          const bv = b[col];
          if (typeof av === 'number' && typeof bv === 'number') {
            return asc ? av - bv : bv - av;
          }
          return asc
            ? String(av || '').localeCompare(String(bv || ''))
            : String(bv || '').localeCompare(String(av || ''));
        });
      }
      if (limitCount !== null) {
        out = out.slice(0, limitCount);
      }
      return { data: out, error: null };
    };

    const builder: Record<string, unknown> = {
      select() {
        return builder;
      },
      eq(col: keyof MemoryRow, val: unknown) {
        filters.push((r) => r[col] === val);
        return builder;
      },
      in(col: keyof MemoryRow, vals: unknown[]) {
        filters.push((r) => vals.includes(r[col]));
        return builder;
      },
      is(col: keyof MemoryRow, val: unknown) {
        filters.push((r) => (val === null ? r[col] === null : r[col] === val));
        return builder;
      },
      order(col: keyof MemoryRow, opts?: { ascending?: boolean }) {
        orderSpec = { col, asc: opts?.ascending !== false };
        return builder;
      },
      limit(n: number) {
        limitCount = n;
        return builder;
      },
      update(patch: Partial<MemoryRow>) {
        mode = 'update';
        updatePatch = patch;
        return builder;
      },
      delete() {
        mode = 'delete';
        return builder;
      },
      upsert(items: Array<Partial<MemoryRow>>) {
        mode = 'upsert';
        upsertPayload = items;
        return builder;
      },
      async maybeSingle() {
        const res = await execute();
        const arr = Array.isArray(res.data) ? res.data : [];
        return { data: arr[0] ?? null, error: null };
      },
      then(resolve: (val: { data: unknown; error: null }) => void) {
        return execute().then(resolve);
      },
    };
    return builder;
  };

  return {
    rows,
    client: {
      from: (table: string) => makeBuilder(table),
    } as unknown as SupabaseClient,
  };
}

test('1. Noise Filter & Deduplication: minor typos trigger 0 Vertex calls; meaningful rewrite distills with gemini-3.8-flash low and reinforces duplicates', async () => {
  const db = createInMemoryPlaybookSupabase();
  const initialBeats = [
    {
      beatIndex: 0,
      label: 'Hook',
      spokenScript:
        'Hey everyone, today I want to talk about testing a budget camera lens for thirty full days in downtown lighting.',
    },
    {
      beatIndex: 1,
      label: 'Setup',
      spokenScript:
        'Most creators assume cheap glass ruins skin tones and autofocus speed during handheld street shoots.',
    },
  ];

  // Minor 1-word typo fix (< 4 words & < 15% churn) -> 0 Vertex calls!
  const minorEditBeats = [
    {
      beatIndex: 0,
      label: 'Hook',
      spokenScript:
        'Hey everyone, today I want to talk about testing a budget camera lens for 30 full days in downtown lighting.',
    },
    initialBeats[1],
  ];

  let modelCalls = 0;
  const minorResult = await distillRulesFromScriptEdits({
    userId: 'user-alpha',
    profileId: 'prof-1',
    structureArchetype: 'experiment_verdict',
    initialBeats,
    currentBeats: minorEditBeats,
    supabase: db.client,
    modelCaller: async () => {
      modelCalls += 1;
      return JSON.stringify({ rules: [] });
    },
  });

  assert.equal(minorResult.skipped, true);
  assert.equal(minorResult.reason, 'below_noise_threshold');
  assert.equal(minorResult.vertexCalled, false);
  assert.equal(modelCalls, 0);

  // Meaningful rewrite -> invokes gemini-3.8-flash (low) and saves rule
  const meaningfulBeats = [
    {
      beatIndex: 0,
      label: 'Hook',
      spokenScript:
        'I shot 30 days on a $99 lens in harsh downtown light — here is the brutal verdict.',
    },
    initialBeats[1],
  ];

  let observedModel = '';
  let observedThinking = '';
  const firstDistill = await distillRulesFromScriptEdits({
    userId: 'user-alpha',
    profileId: 'prof-1',
    structureArchetype: 'experiment_verdict',
    initialBeats,
    currentBeats: meaningfulBeats,
    supabase: db.client,
    modelCaller: async (params) => {
      modelCalls += 1;
      observedModel = params.model;
      observedThinking = params.thinkingLevel;
      return JSON.stringify({
        rules: [
          {
            ruleText:
              'State the concrete constraint, budget, and timeframe in the first 12 words on experiment hooks.',
            antiPattern: 'reflective warm-up greetings like hey everyone today',
            scope: 'structure_beat',
            structureArchetype: 'experiment_verdict',
            confidence: 0.78,
          },
        ],
      });
    },
  });

  assert.equal(firstDistill.skipped, false);
  assert.equal(firstDistill.vertexCalled, true);
  assert.equal(observedModel, TIER_2_CREATIVE_MODEL);
  assert.equal(observedThinking, 'low');
  assert.equal(firstDistill.newRules.length, 1);
  assert.equal(firstDistill.newRules[0].evidenceCount, 1);

  // Re-submitting identical diff hash -> skipped with 0 extra Vertex calls
  const sameHashRes = await distillRulesFromScriptEdits({
    userId: 'user-alpha',
    profileId: 'prof-1',
    structureArchetype: 'experiment_verdict',
    initialBeats,
    currentBeats: meaningfulBeats,
    lastDistilledDiffHash: firstDistill.diff.diffHash,
    supabase: db.client,
    modelCaller: async () => {
      modelCalls += 1;
      return JSON.stringify({ rules: [] });
    },
  });
  assert.equal(sameHashRes.skipped, true);
  assert.equal(sameHashRes.reason, 'already_distilled_diff_hash');
  assert.equal(modelCalls, 1);

  // Semantically/token-similar rule (>= 0.65 overlap) -> reinforces existing row instead of duplicating
  const secondMeaningfulBeats = [
    {
      beatIndex: 0,
      label: 'Hook',
      spokenScript:
        'I filmed 14 nights on a $99 lens with zero studio lights and broke down every clip.',
    },
    initialBeats[1],
  ];
  const secondDistill = await distillRulesFromScriptEdits({
    userId: 'user-alpha',
    profileId: 'prof-1',
    structureArchetype: 'experiment_verdict',
    initialBeats,
    currentBeats: secondMeaningfulBeats,
    supabase: db.client,
    modelCaller: async () => {
      modelCalls += 1;
      return JSON.stringify({
        rules: [
          {
            ruleText:
              'On experiment hooks, state the concrete constraint, budget, and timeframe in the first 12 words.',
            antiPattern: 'warm-up greetings',
            scope: 'structure_beat',
            structureArchetype: 'experiment_verdict',
            confidence: 0.8,
          },
        ],
      });
    },
  });

  assert.equal(secondDistill.newRules.length, 0);
  assert.equal(secondDistill.reinforcedRules.length, 1);
  assert.equal(secondDistill.reinforcedRules[0].evidenceCount, 2);
  assert.ok(secondDistill.reinforcedRules[0].utilityScore > firstDistill.newRules[0].utilityScore);

  const playbook = await listScriptPlaybook({
    userId: 'user-alpha',
    profileId: 'prof-1',
    supabase: db.client,
  });
  assert.equal(playbook.rules.length, 1, 'Duplicate rule must reinforce instead of inserting a second row');
});

test('2. Anti-Pollution & Golden Exemplar Gate: Untested / 0-metric drafts REJECTED; verified Banger, Filmed Clean, and Pinned SUCCEED', async () => {
  const db = createInMemoryPlaybookSupabase();
  const sampleBeats = [
    { section: 'Hook', spokenScript: 'I tested a $99 lens for 30 days in downtown neon.' },
    { section: 'Proof', spokenScript: 'Look at the corner sharpness at f/2.8 compared to my $1,400 prime.' },
    { section: 'Verdict', spokenScript: 'Keep the cheap lens for travel and save $1,300.' },
  ];

  // Untested draft -> REJECTED with 0 writes
  const untestedOutcome = await recordScriptOutcomeMemory({
    userId: 'user-alpha',
    profileId: 'prof-1',
    scriptId: 'draft-untested',
    title: 'Untested Draft',
    structureArchetype: 'experiment_verdict',
    beats: sampleBeats,
    outcome: 'untested',
    metrics: { views: 0, likes: 0, saves: 0 },
    reusableRules: ['Always start with a loud sound effect.'],
    supabase: db.client,
  });
  assert.equal(untestedOutcome.skipped, true);
  assert.equal(untestedOutcome.rulesSaved, 0);
  assert.equal(untestedOutcome.exemplarSaved, false);

  // 0-metric "Banger" claim -> REJECTED
  const zeroMetricBanger = await recordScriptOutcomeMemory({
    userId: 'user-alpha',
    profileId: 'prof-1',
    scriptId: 'draft-zero-metric',
    title: 'Fake Banger',
    structureArchetype: 'experiment_verdict',
    beats: sampleBeats,
    outcome: 'banger',
    metrics: { views: 0, saves: 0, followersGained: 0 },
    reusableRules: ['Fake unverified rule'],
    supabase: db.client,
  });
  assert.equal(zeroMetricBanger.skipped, true);
  assert.equal(db.rows.length, 0);

  // Unfilmed draft fails filmed_clean gate
  const unfilmedGate = evaluateGoldenExemplarQualification({
    trigger: 'filmed_clean',
    productionStage: 'scripted',
    overallChurnRatio: 0.05,
    qualityAudit: { finalScore: 95 },
  });
  assert.equal(unfilmedGate.qualified, false);

  // Verified Banger with real metrics -> SUCCEEDS
  const realBanger = await recordScriptOutcomeMemory({
    userId: 'user-alpha',
    profileId: 'prof-1',
    scriptId: 'script-banger-1',
    title: '30-Day $99 Lens Experiment',
    structureArchetype: 'experiment_verdict',
    format: 'talking_head',
    beats: sampleBeats,
    outcome: 'banger',
    metrics: { views: 185000, saves: 6200, followersGained: 1400 },
    reusableRules: ['Show split-screen A/B footage before giving your price verdict.'],
    whyItWorked: 'Concrete budget constraint in beat 1 drove 6.2K saves.',
    supabase: db.client,
  });
  assert.equal(realBanger.skipped, false);
  assert.equal(realBanger.rulesSaved, 1);
  assert.equal(realBanger.exemplarSaved, true);

  // Filmed clean (stage='shot', churn < 0.25, score >= 85) -> SUCCEEDS
  const filmedClean = await upsertGoldenExemplar({
    userId: 'user-alpha',
    profileId: 'prof-1',
    scriptId: 'script-clean-2',
    title: 'Why 80% of Lighting Setups Look Flat',
    structureArchetype: 'contrarian_myth_bust',
    format: 'talking_head',
    beats: sampleBeats,
    qualification: {
      trigger: 'filmed_clean',
      productionStage: 'shot',
      overallChurnRatio: 0.14,
      qualityAudit: { finalScore: 91 },
    },
    supabase: db.client,
  });
  assert.equal(filmedClean.saved, true);
  assert.equal(filmedClean.exemplar?.source, 'filmed_clean');
  assert.equal(filmedClean.exemplar?.utilityScore, 0.78);

  // User pinned -> SUCCEEDS with utilityScore 1.0 & pinned: true
  const userPin = await togglePinGoldenExemplar({
    userId: 'user-alpha',
    profileId: 'prof-1',
    scriptId: 'script-pinned-3',
    title: 'My Favorite Studio Breakdown',
    structureArchetype: 'case_study_breakdown',
    format: 'voiceover_broll',
    beats: sampleBeats,
    whyItWorked: 'Cleanest pacing I ever wrote.',
    supabase: db.client,
  });
  assert.equal(userPin.pinned, true);
  assert.equal(userPin.exemplar?.source, 'user_pinned');
  assert.equal(userPin.exemplar?.utilityScore, 1.0);
});

test('3. Retrieval Cap, Structure Priority & Prompt Injection Order: <= 6 rules, <= 2 exemplars, <= 450 tokens, injected strictly AFTER static prefix head', async () => {
  const db = createInMemoryPlaybookSupabase();

  // Seed 4 genuinely distinct exact-archetype rules + 5 distinct universal ('all') rules -> total 9 eligible
  const exactRuleTexts = [
    'Open experiment hooks with exact dollar budget and calendar timeframe upfront.',
    'Display side-by-side raw waveform comparison mid-clip before declaring winner.',
    'Reveal unexpected failure caveat inside third beat to establish grounded credibility.',
    'Close verdict with clear buy-or-skip recommendation tied to specific buyer profile.',
  ];
  for (let i = 0; i < exactRuleTexts.length; i += 1) {
    await upsertPlaybookRule({
      userId: 'user-alpha',
      profileId: 'prof-1',
      ruleText: exactRuleTexts[i],
      scope: 'structure_beat',
      structureArchetype: 'experiment_verdict',
      source: 'edit_learned',
      confidence: 0.65 + (i + 1) * 0.05,
      utilityScore: 0.65 + (i + 1) * 0.05,
      supabase: db.client,
    });
  }
  const universalRuleTexts = [
    'Trim throat-clearing greetings and jump straight into active conflict.',
    'Prefer active verbs over passive corporate adjectives throughout narration.',
    'Keep spoken cadence clipped under ten words whenever switching camera angles.',
    'Replace vague superlatives with verifiable numbers pulled from studio logs.',
    'Drop generic subscribe begging at the outro and end on sharp punchline.',
  ];
  for (let i = 0; i < universalRuleTexts.length; i += 1) {
    await upsertPlaybookRule({
      userId: 'user-alpha',
      profileId: 'prof-1',
      ruleText: universalRuleTexts[i],
      scope: 'voice_style',
      structureArchetype: 'all',
      source: 'edit_learned',
      confidence: 0.9,
      utilityScore: 0.9,
      supabase: db.client,
    });
  }

  // Seed 3 verbose exemplars for experiment_verdict to prove <= 2 & <= 450 tokens cap
  const verboseBeats = Array.from({ length: 6 }, (_, idx) => ({
    section: `Beat ${idx + 1}`,
    spokenScript:
      'One two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen twenty twentyone twentytwo twentythree twentyfour twentyfive twentysix.',
  }));
  for (let i = 1; i <= 3; i += 1) {
    await upsertGoldenExemplar({
      userId: 'user-alpha',
      profileId: 'prof-1',
      scriptId: `exp-ex-${i}`,
      title: `Experiment Exemplar #${i}`,
      structureArchetype: 'experiment_verdict',
      format: 'talking_head',
      beats: verboseBeats,
      qualification: {
        trigger: 'banger_result',
        outcome: 'banger',
        metrics: { views: 90_000 * i },
      },
      supabase: db.client,
    });
  }

  const ctx = await getScriptLearningContext({
    userId: 'user-alpha',
    profileId: 'prof-1',
    structureArchetype: 'experiment_verdict',
    format: 'talking_head',
    supabase: db.client,
  });

  assert.equal(ctx.learnedRules.length, MAX_RETRIEVED_RULES);
  // First 4 must be exact structureArchetype matches, ahead of 'all' rules even though 'all' had higher utility
  for (let i = 0; i < 4; i += 1) {
    assert.equal(ctx.learnedRules[i].structureArchetype, 'experiment_verdict');
  }
  assert.equal(ctx.learnedRules[4].structureArchetype, 'all');
  assert.ok(ctx.goldenExemplars.length <= MAX_RETRIEVED_EXEMPLARS);
  assert.ok(
    ctx.estimatedExemplarTokens <= MAX_EXEMPLAR_CONTEXT_TOKENS,
    `Exemplar tokens (${ctx.estimatedExemplarTokens}) must be <= ${MAX_EXEMPLAR_CONTEXT_TOKENS}`
  );
  // Verify beat excerpt truncation <= 24 words
  for (const ex of ctx.goldenExemplars) {
    for (const beat of ex.beatCadence) {
      const words = beat.excerpt.split(/\s+/).filter(Boolean);
      assert.ok(words.length <= 24, `Beat excerpt exceeded 24 words: ${words.length}`);
    }
  }

  // Verify generateScriptFromBrief appends Playbook AFTER static prompt head & persists initialAiBeatsSnapshot + appliedRuleIds
  let capturedPrompt = '';
  const genRes = await generateScriptFromBrief(
    {
      userId: 'user-alpha',
      profileId: 'prof-1',
      mode: 'from_scratch',
      answers: {
        subject: 'I tested a $99 manual lens for 30 days in low light',
        video_goal: 'Position / Show Expertise',
        personal_proof: 'Shot 12 client reels with it',
        hook_angle: 'Budget gear beats expensive hype',
        shoot_style: 'Talking Head + B-Roll',
      },
      targetDurationSec: 35,
    },
    {
      buildBrainContextFn: async () =>
        ({
          userId: 'user-alpha',
          profileId: 'prof-1',
          taskType: 'script_studio',
          playbook: null,
          personalWinners: [],
          nichePatterns: [],
          playbookStatus: 'empty',
          dna: {
            brandName: 'Alex Studio',
            handle: 'alexfilms',
            primaryNiche: 'Filmmaking',
            secondaryNiches: ['Camera Gear'],
            nicheAllocationMode: 'weighted',
            subNiches: ['Budget Lenses'],
            targetAudience: 'Indie filmmakers and solo creators',
            coreOffers: 'Lighting Guide',
            toneOfVoice: 'Direct, gritty, practical',
            gearFormat: 'Sony FX3',
            nle: 'DaVinci Resolve',
            visualVibe: 'Moody neon street cinema',
            contentOutputLanguage: 'English',
            wpm: 145,
            tabooWords: [],
            viralPatternMode: 'respect_and_debate',
            filmingSlots: [],
            publishingFrequency: '3 posts/week',
            creatorMemoryRules: [],
            dislikedFormats: [],
            dislikedStyles: [],
            dislikedArchetypes: [],
          },
        }) as never,
      getScriptLearningContextFn: async () => ctx,
      callStructuredAiFn: async ({ prompt }) => {
        capturedPrompt = prompt;
        return {
          title: '30-Day $99 Lens Experiment',
          subtitle: 'Filmmaking · 35s Brief',
          episodeGoal: 'Prove cheap glass works when lighting is right.',
          audioDirection: 'Dry studio mic with subtle whoosh transitions.',
          studioSetup: {
            framingLighting: 'Key light at 45 degrees on Sony FX3.',
            bRollNeeded: 'Split-screen low light comparison clips.',
          },
          activeOnScreenHook: '$99 LENS FOR 30 DAYS',
          hookAlternatives: ['CHEAP GLASS VS $1400 PRIME', 'STOP BUYING EXPENSIVE LENSES'],
          beats: [
            {
              label: 'Hook',
              startSec: 0,
              endSec: 7,
              spokenText: 'I shot thirty days on a ninety nine dollar lens in downtown low light.',
              deliveryNote: 'Fast and direct',
              visualDirection: 'Hold up the $99 lens toward camera',
              audioOrCutCue: 'Hard cut on beat',
              onScreenText: '$99 LENS · 30 DAYS',
            },
            {
              label: 'Proof',
              startSec: 7,
              endSec: 22,
              spokenText: 'Look at these twelve client reels side by side with my fourteen hundred dollar prime.',
              deliveryNote: 'Measured authority',
              visualDirection: 'Split screen comparison footage',
              audioOrCutCue: 'Subtle riser',
              onScreenText: '12 CLIENT REELS',
            },
            {
              label: 'Verdict',
              startSec: 22,
              endSec: 35,
              spokenText: 'Lighting beats expensive glass every time, so keep the budget lens and light your scene right.',
              deliveryNote: 'Confident close',
              visualDirection: 'Cut back to key-lit talking head',
              audioOrCutCue: 'Clean stop',
              onScreenText: 'LIGHTING > GLASS',
            },
          ],
          socialCaption: '30 days on a $99 lens changed how I pack my camera bag.',
        };
      },
    }
  );

  const staticHeadIdx = capturedPrompt.indexOf('ACTIVE CREATOR DNA');
  const playbookIdx = capturedPrompt.indexOf('CREATOR SELF-TEACHING PLAYBOOK');
  assert.ok(staticHeadIdx >= 0, 'Static prompt head must remain intact');
  assert.ok(
    playbookIdx > staticHeadIdx,
    'Dynamic AI Playbook MUST be injected strictly AFTER the static prompt head'
  );
  assert.equal(genRes.script.structureArchetype, 'experiment_verdict');
  assert.equal(genRes.script.initialAiBeatsSnapshot?.length, 3);
  assert.deepEqual(genRes.script.appliedRuleIds, ctx.appliedRuleIds);
});

test('4. Utility Decay, Auto-Pruning, Pin Protection & Per-Profile Caps', async () => {
  const db = createInMemoryPlaybookSupabase();

  const unpinnedRes = await upsertPlaybookRule({
    userId: 'user-alpha',
    profileId: 'prof-1',
    ruleText: 'Use slow rhetorical questions before stating your point.',
    scope: 'voice_style',
    structureArchetype: 'all',
    source: 'edit_learned',
    confidence: 0.56,
    utilityScore: 0.55,
    pinned: false,
    supabase: db.client,
  });
  const pinnedRes = await upsertPlaybookRule({
    userId: 'user-alpha',
    profileId: 'prof-1',
    ruleText: 'Always open with a concrete number or timeframe in the first sentence.',
    scope: 'voice_style',
    structureArchetype: 'all',
    source: 'edit_learned',
    confidence: 0.6,
    utilityScore: 0.55,
    pinned: true,
    supabase: db.client,
  });
  assert.ok(unpinnedRes.rule && pinnedRes.rule);

  // Simulate 3 retrievals + repeated heavy rewrite churn (> 0.50)
  for (let i = 0; i < 3; i += 1) {
    await getScriptLearningContext({
      userId: 'user-alpha',
      profileId: 'prof-1',
      structureArchetype: 'experiment_verdict',
      trackRetrieval: true,
      supabase: db.client,
    });
    await recordAppliedRulesFeedback({
      userId: 'user-alpha',
      profileId: 'prof-1',
      appliedRuleIds: [unpinnedRes.rule.id, pinnedRes.rule.id],
      overallChurnRatio: 0.72,
      supabase: db.client,
    });
  }

  const afterDecay = await listScriptPlaybook({
    userId: 'user-alpha',
    profileId: 'prof-1',
    supabase: db.client,
  });
  assert.equal(
    afterDecay.rules.some((r) => r.id === unpinnedRes.rule!.id),
    false,
    'Unpinned low-utility rule (< 0.25 after >= 3 retrievals) must auto-prune'
  );
  assert.equal(
    afterDecay.rules.some((r) => r.id === pinnedRes.rule!.id),
    true,
    'Pinned rule must NEVER be pruned'
  );

  // Verify per-profile cap <= 30 rules and <= 12 exemplars (pinned preserved)
  const capDomains = [
    ['aperture', 'exposure', 'diaphragm'],
    ['shutter', 'motionblur', 'cadence'],
    ['microphone', 'cardioid', 'preamp'],
    ['colorgrade', 'lutpack', 'skintone'],
    ['tripod', 'fluidhead', 'panning'],
    ['storyboard', 'thumbnail', 'sketch'],
    ['teleprompter', 'eyeline', 'reading'],
    ['soundtrack', 'downbeat', 'ducking'],
    ['keylight', 'falloff', 'contrast'],
    ['rimlight', 'separation', 'hairlight'],
    ['bokeh', 'foreground', 'depth'],
    ['framerate', 'slowmotion', 'playback'],
    ['bitrate', 'codec', 'compression'],
    ['timeline', 'ripple', 'jcut'],
    ['keyframe', 'easing', 'bezier'],
    ['stabilizer', 'horizon', 'walking'],
    ['gimbal', 'orbit', 'parallax'],
    ['monopod', 'runandgun', 'mobility'],
    ['reflector', 'bounce', 'fill'],
    ['diffuser', 'softness', 'silk'],
    ['backdrop', 'seamless', 'texture'],
    ['lavalier', 'collar', 'rustle'],
    ['shotgun', 'overhead', 'boom'],
    ['waveform', 'clipping', 'headroom'],
    ['histogram', 'highlights', 'shadows'],
    ['vectorscope', 'saturation', 'hue'],
    ['anamorphic', 'flare', 'squeeze'],
    ['primeglass', 'sharpness', 'vignette'],
    ['telephoto', 'compression', 'portrait'],
    ['ultrawide', 'distortion', 'architecture'],
    ['ndfilter', 'daylight', 'variable'],
    ['softbox', 'octabox', 'grid'],
    ['barndoor', 'spill', 'flagging'],
    ['cstand', 'sandbag', 'knuckle'],
  ];
  for (let i = 0; i < capDomains.length; i += 1) {
    const [w1, w2, w3] = capDomains[i];
    await upsertPlaybookRule({
      userId: 'user-cap',
      profileId: 'prof-cap',
      ruleText: `Emphasize ${w1} control alongside ${w2} precision and ${w3} clarity.`,
      scope: 'voice_style',
      structureArchetype: 'all',
      source: 'edit_learned',
      utilityScore: i === 0 ? 0.3 : 0.6 + (i % 4) * 0.05,
      pinned: i === 0, // lowest utility, yet pinned -> must survive cap eviction!
      supabase: db.client,
    });
  }
  for (let i = 0; i < 15; i += 1) {
    await upsertGoldenExemplar({
      userId: 'user-cap',
      profileId: 'prof-cap',
      scriptId: `cap-script-${i}`,
      title: `Cap Exemplar ${i}`,
      structureArchetype: 'experiment_verdict',
      beats: [{ section: 'Hook', spokenScript: `Unique script number ${i} hook line.` }],
      qualification:
        i === 0
          ? { trigger: 'user_pinned' }
          : { trigger: 'banger_result', outcome: 'banger', metrics: { views: 50_000 + i * 1000 } },
      supabase: db.client,
    });
  }

  const capPlaybook = await listScriptPlaybook({
    userId: 'user-cap',
    profileId: 'prof-cap',
    supabase: db.client,
  });
  assert.equal(capPlaybook.rules.length, MAX_ACTIVE_RULES_PER_PROFILE);
  assert.equal(capPlaybook.exemplars.length, MAX_GOLDEN_EXEMPLARS_PER_PROFILE);
  assert.ok(
    capPlaybook.rules.some((r) => r.pinned && r.ruleText.includes('aperture')),
    'Pinned rule must never be evicted by profile cap'
  );
  assert.ok(
    capPlaybook.exemplars.some((ex) => ex.pinned && ex.scriptId === 'cap-script-0'),
    'Pinned exemplar must never be evicted by profile cap'
  );
});

test('5. Multi-Tenant Privacy Isolation: User A rules & Golden Exemplars NEVER leak to User B and cannot be mutated by User B', async () => {
  const db = createInMemoryPlaybookSupabase();

  const userARule = await upsertPlaybookRule({
    userId: 'user-A',
    profileId: 'shared-profile-slug',
    ruleText: 'Secret User A cadence: always cite private client retention percentages.',
    scope: 'voice_style',
    structureArchetype: 'all',
    source: 'edit_learned',
    supabase: db.client,
  });
  const userAExemplar = await togglePinGoldenExemplar({
    userId: 'user-A',
    profileId: 'shared-profile-slug',
    scriptId: 'secret-a-script',
    title: 'User A Confidential Winner',
    structureArchetype: 'experiment_verdict',
    beats: [{ section: 'Hook', spokenScript: 'Confidential User A hook.' }],
    supabase: db.client,
  });
  assert.ok(userARule.rule && userAExemplar.exemplar);

  // User B queries with same profileId -> gets ZERO of User A's items
  const userBContext = await getScriptLearningContext({
    userId: 'user-B',
    profileId: 'shared-profile-slug',
    structureArchetype: 'experiment_verdict',
    supabase: db.client,
  });
  assert.equal(userBContext.learnedRules.length, 0);
  assert.equal(userBContext.goldenExemplars.length, 0);
  assert.equal(userBContext.promptBlock, '');

  const userBList = await listScriptPlaybook({
    userId: 'user-B',
    profileId: 'shared-profile-slug',
    supabase: db.client,
  });
  assert.equal(userBList.rules.length, 0);
  assert.equal(userBList.exemplars.length, 0);

  // User B attempts PATCH & DELETE on User A's IDs -> denied (null / false)
  const crossPatch = await updateScriptPlaybookItem({
    userId: 'user-B',
    profileId: 'shared-profile-slug',
    id: userARule.rule.id,
    ruleText: 'Tampered by User B',
    supabase: db.client,
  });
  assert.equal(crossPatch, null);

  const crossDelete = await deleteScriptPlaybookItem({
    userId: 'user-B',
    profileId: 'shared-profile-slug',
    id: userARule.rule.id,
    supabase: db.client,
  });
  assert.equal(crossDelete, false);

  // Verify User A's data is completely intact
  const userAList = await listScriptPlaybook({
    userId: 'user-A',
    profileId: 'shared-profile-slug',
    supabase: db.client,
  });
  assert.equal(userAList.rules.length, 1);
  assert.equal(userAList.exemplars.length, 1);
  assert.equal(
    userAList.rules[0].ruleText,
    'Secret User A cadence: always cite private client retention percentages.'
  );

  // Verify Copilot episodic memory list does NOT leak raw JSON playbook rows
  const copilotMemories = await listActiveEpisodicMemories({
    userId: 'user-A',
    profileId: 'shared-profile-slug',
    bypassCache: true,
    supabase: db.client,
  });
  assert.equal(
    copilotMemories.length,
    0,
    'Script Playbook JSON rows must not pollute Copilot plain-text episodic notes'
  );
});

test('6. Node 22 Native ESM Guard: zero extensionless relative runtime imports in self-teaching server modules', () => {
  const files = [
    path.resolve('server/scriptPlaybookService.ts'),
    path.resolve('server/scriptLearningService.ts'),
    path.resolve('server/scriptBriefService.ts'),
  ];
  const bareRelativeImportRegex =
    /^\s*import\s+(?!type\b)[\s\S]*?\sfrom\s+['"](\.\.?\/[^'"]+)['"]/;

  for (const filePath of files) {
    const src = fs.readFileSync(filePath, 'utf8');
    const lines = src.split('\n');
    for (let i = 0; i < lines.length; i += 1) {
      const m = lines[i].match(bareRelativeImportRegex);
      if (m) {
        const spec = m[1];
        assert.ok(
          /\.(?:ts|js|mjs|cjs|json)$/.test(spec),
          `Extensionless runtime relative import found in ${path.basename(filePath)}:${i + 1} -> "${spec}"`
        );
      }
    }
  }

  // Also verify pure deterministic diff hash stability
  const diffA = computeScriptEditDiff(
    [{ label: 'Hook', spokenScript: 'Old opening hook sentence here.' }],
    [{ label: 'Hook', spokenScript: 'Sharp direct opening constraint right now.' }]
  );
  const diffB = computeScriptEditDiff(
    [{ label: 'Hook', spokenScript: 'Old opening hook sentence here.' }],
    [{ label: 'Hook', spokenScript: 'Sharp direct opening constraint right now.' }]
  );
  assert.equal(diffA.diffHash, diffB.diffHash);
  assert.equal(
    shouldSkipEditDistillation({ diff: diffA, lastDistilledDiffHash: diffB.diffHash }).skip,
    true
  );
});
