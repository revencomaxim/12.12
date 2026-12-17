import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  FOUR_HANDS_TOOL_DECLARATIONS,
  FOUR_HANDS_TOOL_NAMES,
  MAX_CHAIN_STEPS,
  executeFourHandsToolCall,
  shouldEscalateToHydrogenSynthesis,
  type FourHandsToolName,
} from '../src/services/brain/fourHandsRegistry.ts';
import {
  runTwoTierFourHandsAgentTurn,
  type ChainStepStreamEvent,
} from '../src/services/aiRouter.ts';
import {
  createUndoBatchId,
  getProactiveDirectorNudges,
  invalidateEpisodicMemoryCache,
  recordActionLedgerBatch,
  revertActionLedgerBatch,
  type AgentLedgerMutationInput,
  type EpisodicMemoryRow,
} from '../src/services/brain/agentMemoryService.ts';
import {
  distillAndPersistPerformanceRules,
  formatPerformanceRulesPromptBlock,
  listVerifiedPerformanceRules,
  validatePerformanceLearningEligibility,
} from '../src/services/brain/performanceLearningService.ts';
import {
  generateIdeaLockedBriefSparks,
  generateScriptFromBrief,
} from './scriptBriefService.ts';
import type { CreatorBrainContext } from './creatorBrain.ts';

type Row = Record<string, any>;

function createMockSupabase(initialTables: Record<string, Row[]> = {}): {
  supabase: SupabaseClient;
  tables: Record<string, Row[]>;
} {
  const tables: Record<string, Row[]> = {
    agent_threads: [],
    agent_messages: [],
    agent_action_ledger: [],
    agent_episodic_memories: [],
    strategy_board_items: [],
    timeline_items: [],
    user_vault_reels: [],
    user_tracked_channels: [],
    user_image_notes: [],
    user_radar_feedback: [],
    user_radar_taste: [],
    niche_learning_jobs: [],
    global_reels: [],
    global_audio_tracks: [],
    studio_records: [],
    ...initialTables,
  };

  function makeQuery(tableName: string) {
    if (!tables[tableName]) tables[tableName] = [];
    const filters: Array<(row: Row) => boolean> = [];
    const orders: Array<{ col: string; ascending: boolean }> = [];
    let limitCount: number | null = null;
    let mode: 'select' | 'insert' | 'upsert' | 'update' | 'delete' = 'select';
    let payload: any = null;
    let upsertConflictCols: string[] = [];
    let selectHead = false;
    let wantsCount = false;
    let singleMode: 'none' | 'single' | 'maybeSingle' = 'none';

    const applyFilters = (rows: Row[]) => rows.filter((r) => filters.every((f) => f(r)));

    const applyOrderAndLimit = (rows: Row[]) => {
      let out = [...rows];
      if (orders.length > 0) {
        out.sort((a, b) => {
          for (const ord of orders) {
            const av = a[ord.col];
            const bv = b[ord.col];
            if (av === bv) continue;
            if (av == null) return 1;
            if (bv == null) return -1;
            const cmp =
              typeof av === 'number' && typeof bv === 'number'
                ? av - bv
                : String(av).localeCompare(String(bv));
            if (cmp !== 0) return ord.ascending ? cmp : -cmp;
          }
          return 0;
        });
      }
      if (typeof limitCount === 'number') {
        out = out.slice(0, limitCount);
      }
      return out;
    };

    const execute = async () => {
      const store = tables[tableName];

      if (mode === 'insert') {
        const list = Array.isArray(payload) ? payload : [payload];
        const inserted: Row[] = [];
        for (const item of list) {
          const row: Row = {
            id: item.id || crypto.randomUUID(),
            created_at: item.created_at || new Date().toISOString(),
            updated_at: item.updated_at || item.created_at || new Date().toISOString(),
            ...item,
          };
          store.push(row);
          inserted.push({ ...row });
        }
        if (singleMode === 'single' || singleMode === 'maybeSingle') {
          return { data: inserted[0] ?? null, error: null };
        }
        return { data: inserted, error: null };
      }

      if (mode === 'upsert') {
        const list = Array.isArray(payload) ? payload : [payload];
        const out: Row[] = [];
        for (const item of list) {
          const matchIdx =
            upsertConflictCols.length > 0
              ? store.findIndex((existing) =>
                  upsertConflictCols.every(
                    (col) => existing[col] != null && existing[col] === item[col]
                  )
                )
              : -1;
          if (matchIdx >= 0) {
            store[matchIdx] = {
              ...store[matchIdx],
              ...item,
              id: store[matchIdx].id,
              updated_at: item.updated_at || new Date().toISOString(),
            };
            out.push({ ...store[matchIdx] });
          } else {
            const row: Row = {
              id: item.id || crypto.randomUUID(),
              created_at: item.created_at || new Date().toISOString(),
              updated_at: item.updated_at || item.created_at || new Date().toISOString(),
              ...item,
            };
            store.push(row);
            out.push({ ...row });
          }
        }
        if (singleMode === 'single' || singleMode === 'maybeSingle') {
          return { data: out[0] ?? null, error: null };
        }
        return { data: out, error: null };
      }

      if (mode === 'update') {
        const updated: Row[] = [];
        for (let i = 0; i < store.length; i++) {
          if (filters.every((f) => f(store[i]))) {
            store[i] = { ...store[i], ...payload };
            updated.push({ ...store[i] });
          }
        }
        if (singleMode === 'single' || singleMode === 'maybeSingle') {
          return { data: updated[0] ?? null, error: null };
        }
        return { data: updated, error: null };
      }

      if (mode === 'delete') {
        const kept: Row[] = [];
        const removed: Row[] = [];
        for (const row of store) {
          if (filters.every((f) => f(row))) removed.push(row);
          else kept.push(row);
        }
        tables[tableName] = kept;
        return { data: removed, error: null };
      }

      const matched = applyOrderAndLimit(applyFilters(store)).map((r) => ({ ...r }));
      if (selectHead) {
        return { data: null, count: applyFilters(store).length, error: null };
      }
      if (singleMode === 'single') {
        if (matched.length === 0) {
          return { data: null, error: { message: 'Row not found' } };
        }
        return { data: matched[0], error: null };
      }
      if (singleMode === 'maybeSingle') {
        return { data: matched[0] ?? null, error: null };
      }
      return {
        data: matched,
        ...(wantsCount ? { count: applyFilters(store).length } : {}),
        error: null,
      };
    };

    const builder: any = {
      select(_cols?: string, opts?: { count?: string; head?: boolean }) {
        if (opts?.head) selectHead = true;
        if (opts?.count) wantsCount = true;
        return builder;
      },
      insert(rows: any) {
        mode = 'insert';
        payload = rows;
        return builder;
      },
      upsert(rows: any, opts?: { onConflict?: string }) {
        mode = 'upsert';
        payload = rows;
        upsertConflictCols = opts?.onConflict
          ? opts.onConflict.split(',').map((s) => s.trim()).filter(Boolean)
          : [];
        return builder;
      },
      update(patch: any) {
        mode = 'update';
        payload = patch;
        return builder;
      },
      delete() {
        mode = 'delete';
        return builder;
      },
      eq(col: string, val: any) {
        filters.push((r) => r[col] === val);
        return builder;
      },
      is(col: string, val: any) {
        filters.push((r) => (val === null ? r[col] == null : r[col] === val));
        return builder;
      },
      lt(col: string, val: any) {
        filters.push((r) => r[col] != null && String(r[col]) < String(val));
        return builder;
      },
      gt(col: string, val: any) {
        filters.push((r) => r[col] != null && String(r[col]) > String(val));
        return builder;
      },
      gte(col: string, val: any) {
        filters.push((r) => r[col] != null && String(r[col]) >= String(val));
        return builder;
      },
      in(col: string, vals: any[]) {
        const set = new Set(vals);
        filters.push((r) => set.has(r[col]));
        return builder;
      },
      or() {
        return builder;
      },
      order(col: string, opts?: { ascending?: boolean }) {
        orders.push({ col, ascending: opts?.ascending !== false });
        return builder;
      },
      limit(n: number) {
        limitCount = n;
        return builder;
      },
      single() {
        singleMode = 'single';
        return execute();
      },
      maybeSingle() {
        singleMode = 'maybeSingle';
        return execute();
      },
      then(onFulfilled: any, onRejected: any) {
        return execute().then(onFulfilled, onRejected);
      },
    };
    return builder;
  }

  const supabase = {
    from(tableName: string) {
      return makeQuery(tableName);
    },
  } as unknown as SupabaseClient;

  return { supabase, tables };
}

function createStudioStoreHelpers(tables: Record<string, Row[]>) {
  const studioRecords = tables.studio_records;
  return {
    getStudioRecordPayload: async (
      userId: string,
      collection: string,
      recordId: string
    ): Promise<Record<string, unknown> | null> => {
      const hit = studioRecords.find(
        (r) => r.user_id === userId && r.collection === collection && r.record_id === recordId
      );
      return hit ? ({ ...hit.payload } as Record<string, unknown>) : null;
    },
    upsertStudioRecord: async (
      userId: string,
      collection: string,
      recordId: string,
      payload: Record<string, unknown>
    ): Promise<{ recordId: string; clientUpdatedAt: string }> => {
      const idx = studioRecords.findIndex(
        (r) => r.user_id === userId && r.collection === collection && r.record_id === recordId
      );
      const clientUpdatedAt = new Date().toISOString();
      const row = {
        user_id: userId,
        collection,
        record_id: recordId,
        payload: { ...payload },
        updated_at: clientUpdatedAt,
      };
      if (idx >= 0) studioRecords[idx] = row;
      else studioRecords.push(row);
      return { recordId, clientUpdatedAt };
    },
    deleteStudioRecord: async (
      userId: string,
      collection: string,
      recordId: string
    ): Promise<boolean> => {
      const prevLen = tables.studio_records.length;
      tables.studio_records = tables.studio_records.filter(
        (r) => !(r.user_id === userId && r.collection === collection && r.record_id === recordId)
      );
      return tables.studio_records.length < prevLen;
    },
    listStudioRecordsByCollections: async (
      userId: string,
      collections: string[],
      limit = 40
    ) => {
      const set = new Set(collections);
      return studioRecords
        .filter((r) => r.user_id === userId && set.has(r.collection))
        .slice(0, limit)
        .map((r) => ({
          collection: String(r.collection),
          recordId: String(r.record_id),
          payload: (r.payload || {}) as Record<string, unknown>,
          clientUpdatedAt: String(r.updated_at || new Date().toISOString()),
        }));
    },
  };
}

function buildTestBrainCtx(overrides: Partial<CreatorBrainContext> = {}): CreatorBrainContext {
  return {
    userId: 'user-creator-1',
    profileId: 'default',
    taskType: 'script_studio',
    playbook: null,
    personalWinners: [],
    nichePatterns: [],
    playbookStatus: 'empty',
    dna: {
      brandName: 'Cinema Lab Studio',
      handle: 'cinemalab',
      primaryNiche: 'Street Photography & Cinematic Filmmaking',
      secondaryNiches: ['Lighting Breakdown'],
      nicheAllocationMode: 'weighted',
      subNiches: ['Mobile Lighting'],
      targetAudience: 'Solo mobile filmmakers and visual storytellers',
      coreOffers: 'Creator lighting & editing presets',
      toneOfVoice: 'Calm, confident director on set with crisp concrete examples',
      gearFormat: 'iPhone 16 Pro + 1 key cob light',
      nle: 'DaVinci Resolve',
      visualVibe: 'Warm amber contrast',
      contentOutputLanguage: 'English',
      wpm: 145,
      tabooWords: ['game changer', 'secret hack'],
      viralPatternMode: 'respect_and_debate',
      filmingSlots: [],
      publishingFrequency: '4 posts/week',
      creatorMemoryRules: ['Keep framing punchy and intentional'],
      dislikedFormats: [],
      dislikedStyles: [],
      dislikedArchetypes: [],
    },
    ...overrides,
  };
}

test('Brain V2 invariant: active Four-Hands tool count remains strictly <= 16 and MAX_CHAIN_STEPS === 5', () => {
  assert.equal(FOUR_HANDS_TOOL_DECLARATIONS.length, 16);
  assert.equal(FOUR_HANDS_TOOL_NAMES.length, 16);
  assert.ok(FOUR_HANDS_TOOL_DECLARATIONS.length <= 16);
  assert.equal(MAX_CHAIN_STEPS, 5);
});

test('Hand 3: Autonomous Vault -> Script -> Visual Story -> Timeline chain streams chain_step frames, consumes pre-computed Vault prep with 0 real-time video analysis, and rolls back atomically on Undo', async () => {
  const userId = 'user-chain-1';
  const profileId = 'default';
  const { supabase, tables } = createMockSupabase({
    user_vault_reels: [
      {
        user_id: userId,
        shortcode: 'VAULT_TOP_99',
        analysis_status: 'completed',
        vault_category: 'Lighting Breakdown',
        vault_tags: ['lighting', 'hook'],
        dna_adapt_prep_json: {
          hookFormula: 'Visual light switch before/after in frame 1',
          beatMap: ['0-3s Key light contrast reveal', '3-15s 45-degree diff setup', '15-30s Grade comparison'],
          recommendedAngle: 'Show harsh overhead vs 45-degree key side by side',
        },
      },
    ],
    global_reels: [
      {
        shortcode: 'VAULT_TOP_99',
        title: 'Why 1-Light Interviews Look Expensive',
        creator_handle: 'cinemalab',
        views: 420000,
        outlier_score: 4.8,
        video_format: 'talking_head_demo',
        transcript_text: 'Move your key light 45 degrees off axis and kill the ceiling bulb.',
        deep_analysis_json: {
          hookMechanics: 'Immediate shadow-contrast visual proof in first 1.2s',
          pacingBeats: ['Contrast open', 'Angle shift', 'Before/After'],
        },
      },
    ],
  });
  const studioHelpers = createStudioStoreHelpers(tables);
  const batchId = createUndoBatchId();
  const collectedChainEvents: ChainStepStreamEvent[] = [];
  const ledgerMutations: AgentLedgerMutationInput[] = [];
  let analyzeReelCalled = false;

  const modelRounds: Array<{
    functionCalls?: Array<{ id: string; name: FourHandsToolName; args: Record<string, any> }>;
    candidates?: Array<{ content: { role: string; parts: Array<{ text: string }> } }>;
  }> = [
    {
      functionCalls: [
        { id: 'fc_1', name: 'vault_manage', args: { action: 'get_prep', shortcode: 'VAULT_TOP_99' } },
      ],
    },
    {
      functionCalls: [
        {
          id: 'fc_2',
          name: 'studio_workspace_manage',
          args: {
            action: 'create',
            title: '1-Light Shadow Contrast Reel',
            subtitle: 'Adapted from VAULT_TOP_99',
            targetLengthSec: 60,
            beats: [
              { beatNumber: 1, label: 'Hook', startSec: 0, endSec: 4, spokenText: 'Kill your ceiling light right now.', visualDirection: 'Flick ceiling switch off on beat 1' },
              { beatNumber: 2, label: 'Setup', startSec: 4, endSec: 25, spokenText: 'Set a single key light 45 degrees off axis.', visualDirection: 'Show 45-degree angle mark' },
            ],
          },
        },
      ],
    },
    {
      functionCalls: [
        {
          id: 'fc_3',
          name: 'studio_multiformat_draft',
          args: {
            format: 'visual_story',
            title: '1-Light Contrast Teaser',
            aspectRatio: '9:16',
            slides: [
              { role: 'Hook', headline: 'Kill Your Ceiling Bulb', subheadline: 'Immediate contrast fix', layoutPreset: 'single' },
              { role: 'Step 1', headline: '45° Off-Axis Key', subheadline: 'Natural cheek falloff', layoutPreset: 'split' },
              { role: 'Result', headline: 'Cinema Grade On Phone', subheadline: 'Zero extra gear', layoutPreset: 'contact3' },
            ],
          },
        },
        {
          id: 'fc_4',
          name: 'timeline_manage',
          args: {
            action: 'add',
            title: 'Film 1-Light Contrast Reel',
            tabName: 'Upcoming',
            scheduledDate: 'Friday',
          },
        },
      ],
    },
    {
      candidates: [{ content: { role: 'model', parts: [{ text: 'All steps queued cleanly.' }] } }],
    },
  ];
  let modelCallIdx = 0;

  const turnResult = await runTwoTierFourHandsAgentTurn({
    task: 'copilot-chat',
    provider: 'vertex_ai',
    userPromptText: 'Turn my top Vault reel into a 60s script, build a 3-slide Visual Story teaser, and schedule it on Friday',
    contents: [{ role: 'user', parts: [{ text: 'Run chain' }] }],
    tools: FOUR_HANDS_TOOL_DECLARATIONS,
    batchId,
    maxChainSteps: MAX_CHAIN_STEPS,
    decideHydrogenEscalation: ({ executedTools }) =>
      shouldEscalateToHydrogenSynthesis({
        userPromptText: 'Turn my top Vault reel into a 60s script',
        executedTools,
      }),
    onChainStepEvent: (ev) => collectedChainEvents.push({ ...ev }),
    executeTool: async (toolName, args) => {
      const res = await executeFourHandsToolCall(toolName as FourHandsToolName, args, {
        userId,
        profileId,
        isAuthenticated: true,
        userPromptText: 'Turn my top Vault reel into a 60s script, build a 3-slide Visual Story teaser, and schedule it on Friday',
        visualKit: {
          primaryAccentHex: '#E89D3C',
          secondaryAccentHex: '#182230',
          fontPairingId: 'editorial',
          defaultAspectRatio: '9:16',
        },
        supabase,
        deps: {
          getStudioRecordPayload: studioHelpers.getStudioRecordPayload,
          upsertStudioRecord: studioHelpers.upsertStudioRecord,
          analyzeReelWithAi: async () => {
            analyzeReelCalled = true;
            throw new Error('Should NOT run redundant real-time video analysis when dna_adapt_prep_json exists');
          },
        },
      });
      if (Array.isArray(res.ledgerMutations) && res.ledgerMutations.length > 0) {
        ledgerMutations.push(...res.ledgerMutations);
      }
      return {
        ok: res.ok,
        label: res.receipt?.label || toolName,
        ...(res.receipt?.itemId
          ? {
              entity: {
                type: res.receipt.targetView === 'visual-studio' ? 'visual_project' : res.receipt.targetView,
                id: res.receipt.itemId,
                title: res.receipt.label,
                navigateTarget: {
                  targetView: res.receipt.targetView,
                  entityId: res.receipt.itemId,
                },
              },
            }
          : {}),
        ...res.response,
      };
    },
    invokeModelFn: async () => {
      const next = modelRounds[Math.min(modelCallIdx, modelRounds.length - 1)];
      modelCallIdx += 1;
      return {
        candidates: [
          {
            content: {
              role: 'model',
              parts: next.functionCalls
                ? next.functionCalls.map((fc) => ({ functionCall: fc }))
                : next.candidates![0].content.parts,
            },
          },
        ],
        functionCalls: next.functionCalls || [],
      };
    },
    invokeStreamFn: async () =>
      (async function* () {
        yield {
          candidates: [
            {
              content: {
                role: 'model',
                parts: [{ text: 'Built your script, Visual Story teaser deck, and Friday shoot slot.' }],
              },
            },
          ],
          text: 'Built your script, Visual Story teaser deck, and Friday shoot slot.',
        };
      })(),
  });

  assert.equal(analyzeReelCalled, false);
  assert.equal(turnResult.escalatedToHydrogen, true);
  assert.equal(turnResult.failedSteps.length, 0);
  assert.equal(turnResult.chainSteps.length, 4);
  assert.ok(collectedChainEvents.some((e) => e.batchId === batchId && e.status === 'running'));
  assert.ok(collectedChainEvents.filter((e) => e.status === 'done').length >= 4);
  assert.ok(
    turnResult.chainSteps.some((s) => s.entity?.type === 'visual_project' && s.entity.navigateTarget?.targetView === 'visual-studio')
  );

  const scriptsBeforeUndo = tables.studio_records.filter((r) => r.collection === 'scripts');
  const visualBeforeUndo = tables.studio_records.filter((r) => r.collection === 'visualStudioProjects');
  assert.equal(scriptsBeforeUndo.length, 1);
  assert.equal(visualBeforeUndo.length, 1);
  assert.equal(tables.timeline_items.length, 1);

  await recordActionLedgerBatch({
    userId,
    profileId,
    batchId,
    entries: ledgerMutations,
    supabase,
  });
  assert.ok(tables.agent_action_ledger.length >= 3);

  const crossTenantUndo = await revertActionLedgerBatch({
    userId: 'other-attacker-user',
    batchId,
    supabase,
    studioDeps: {
      getStudioRecordPayload: studioHelpers.getStudioRecordPayload,
      upsertStudioRecord: studioHelpers.upsertStudioRecord,
      deleteStudioRecord: studioHelpers.deleteStudioRecord,
    },
  });
  assert.equal(crossTenantUndo.ok, false);
  assert.equal(crossTenantUndo.status, 404);

  const legitimateUndo = await revertActionLedgerBatch({
    userId,
    batchId,
    supabase,
    studioDeps: {
      getStudioRecordPayload: studioHelpers.getStudioRecordPayload,
      upsertStudioRecord: studioHelpers.upsertStudioRecord,
      deleteStudioRecord: studioHelpers.deleteStudioRecord,
    },
  });
  assert.equal(legitimateUndo.ok, true);
  assert.ok(legitimateUndo.revertedCount >= 3);

  const activeVisualAfterUndo = tables.studio_records.filter((r) => r.collection === 'visualStudioProjects');
  const activeScriptsAfterUndo = tables.studio_records.filter((r) => r.collection === 'scripts');
  assert.equal(activeVisualAfterUndo.length, 0);
  assert.equal(activeScriptsAfterUndo.length, 0);
  assert.equal(tables.timeline_items.length, 0);
});

test('Hand 3 guardrails: MAX_CHAIN_STEPS === 5 clamps >5 tool calls, overwrite protection blocks protected scripts inside chains, and partial failures preserve completed steps cleanly', async () => {
  const userId = 'user-chain-guard';
  const profileId = 'default';
  const { supabase, tables } = createMockSupabase();
  const studioHelpers = createStudioStoreHelpers(tables);

  await studioHelpers.upsertStudioRecord(userId, 'scripts', 'script_shot_1', {
    id: 'script_shot_1',
    title: 'Shot Lighting Reel',
    pipelineStage: 'shot',
    spokenScript: 'Original shot lines',
  });

  const guardedExec = await executeFourHandsToolCall(
    'studio_workspace_manage',
    { action: 'update', id: 'script_shot_1', title: 'Overwritten Title' },
    {
      userId,
      profileId,
      isAuthenticated: true,
      userPromptText: 'Overwrite script_shot_1 title right now with Overwritten Title',
      supabase,
      deps: {
        listStudioRecordsByCollections: studioHelpers.listStudioRecordsByCollections,
        getStudioRecordPayload: studioHelpers.getStudioRecordPayload,
        upsertStudioRecord: studioHelpers.upsertStudioRecord,
      },
    }
  );
  assert.equal(Boolean(guardedExec.pendingConfirmation), true);
  assert.equal(tables.studio_records[0].payload.title, 'Shot Lighting Reel');

  let stepExecCount = 0;
  let streamInvocation = 0;
  const turnRes = await runTwoTierFourHandsAgentTurn({
    task: 'copilot-chat',
    provider: 'vertex_ai',
    userPromptText: 'Run multi step test',
    contents: [{ role: 'user', parts: [{ text: 'Run' }] }],
    tools: FOUR_HANDS_TOOL_DECLARATIONS,
    batchId: 'batch_partial_1',
    maxChainSteps: MAX_CHAIN_STEPS,
    executeTool: async (toolName, _args, idx) => {
      stepExecCount += 1;
      if (idx === 3) {
        return { ok: false, error: 'Simulated step 3 timeout', label: `Step 3 (${toolName})` };
      }
      return { ok: true, label: `Step ${idx} ok` };
    },
    invokeModelFn: async () => ({
      candidates: [{ content: { role: 'model', parts: [{ text: 'Partial chain complete; step 3 failed.' }] } }],
      functionCalls: [],
    }),
    invokeStreamFn: async () => {
      streamInvocation += 1;
      if (streamInvocation === 1) {
        return (async function* () {
          yield {
            candidates: [
              {
                content: {
                  role: 'model',
                  parts: Array.from({ length: 7 }, (_, i) => ({
                    functionCall: {
                      id: `fc_${i + 1}`,
                      name: 'board_manage',
                      args: { action: 'list', step: i + 1 },
                    },
                  })),
                },
              },
            ],
            functionCalls: Array.from({ length: 7 }, (_, i) => ({
              id: `fc_${i + 1}`,
              name: 'board_manage',
              args: { action: 'list', step: i + 1 },
            })),
          };
        })();
      }
      return (async function* () {
        yield {
          candidates: [{ content: { role: 'model', parts: [{ text: 'Partial chain complete; step 3 failed.' }] } }],
          text: 'Partial chain complete; step 3 failed.',
        };
      })();
    },
  });

  assert.equal(stepExecCount, MAX_CHAIN_STEPS);
  assert.equal(turnRes.chainSteps.length, MAX_CHAIN_STEPS);
  assert.equal(turnRes.failedSteps.length, 1);
  assert.equal(turnRes.failedSteps[0].stepIndex, 3);
  assert.equal(turnRes.chainSteps.filter((s) => s.status === 'done').length, 4);
});

test('Hand 4A: studio_multiformat_draft visual_story stays on gemini-3.8-flash unless heavy script synthesis and inherits Brand Visual Kit; sfx_match_and_search attaches global_audio_tracks & SFX cues onto target script', async () => {
  const userId = 'user-hand4a';
  const profileId = 'default';
  const { supabase, tables } = createMockSupabase();
  const studioHelpers = createStudioStoreHelpers(tables);

  await studioHelpers.upsertStudioRecord(userId, 'scripts', 'script_target_sfx', {
    id: 'script_target_sfx',
    title: 'Night Street Lighting Demo',
    pipelineStage: 'idea',
    beats: [
      { beatNumber: 1, label: 'Hook', startSec: 0, endSec: 3, spokenText: 'Watch this tungsten switch.' },
      { beatNumber: 2, label: 'Proof', startSec: 3, endSec: 12, spokenText: 'Compare skin tones immediately.' },
    ],
  });

  const escalation = shouldEscalateToHydrogenSynthesis({
    userPromptText: 'Build a 3-slide visual story teaser deck for this reel',
    executedTools: ['studio_multiformat_draft'],
  });
  assert.equal(escalation.escalate, false);
  assert.equal(escalation.thinkingLevel, 'low');

  const visualRes = await executeFourHandsToolCall(
    'studio_multiformat_draft',
    {
      format: 'visual_story',
      title: 'Neon Contrast Teaser',
      linkedScriptId: 'script_target_sfx',
      slides: [
        { role: 'Hook', headline: 'Stop Shooting Flat', subheadline: 'Add negative fill', layoutPreset: 'split' },
        { role: 'Payoff', headline: 'Instant Depth', subheadline: 'Zero extra lights', layoutPreset: 'contact3' },
      ],
    },
    {
      userId,
      profileId,
      isAuthenticated: true,
      userPromptText: 'Build a visual story teaser deck',
      visualKit: {
        primaryAccentHex: '#E89D3C',
        secondaryAccentHex: '#10141C',
        fontPairingId: 'editorial',
        defaultAspectRatio: '4:5',
      },
      supabase,
      deps: {
        getStudioRecordPayload: studioHelpers.getStudioRecordPayload,
        upsertStudioRecord: studioHelpers.upsertStudioRecord,
      },
    }
  );
  assert.equal(visualRes.ok, true);
  assert.equal(visualRes.response.aspectRatio, '4:5');
  assert.equal(visualRes.response.tastePackId, 'brand-kit');
  assert.equal(visualRes.response.inheritedBrandKit, true);
  assert.equal(visualRes.domainEvents?.some((e) => e.event === 'visual_studio:updated'), true);

  const sfxRes = await executeFourHandsToolCall(
    'sfx_match_and_search',
    {
      query: 'dark moody street beats',
      cues: ['whoosh transition', 'sub drop'],
      attachToScriptId: 'script_target_sfx',
    },
    {
      userId,
      profileId,
      isAuthenticated: true,
      userPromptText: 'Match an SFX and moody music vibe to my script',
      supabase,
      deps: {
        getStudioRecordPayload: studioHelpers.getStudioRecordPayload,
        upsertStudioRecord: studioHelpers.upsertStudioRecord,
        queryAudioTracks: async () => [
          {
            audio_id: 'aud_midnight_01',
            title: 'Midnight Concrete',
            artist_name: 'Kairo',
            mood_tag: 'dark moody cinematic',
            bpm: 98,
          },
        ],
        matchSfxForCues: async () => ({
          cuesDetected: ['whoosh transition', 'sub drop'],
          matches: [],
          recommendedPack: [
            { id: 'sfx_whoosh_1', title: 'Crisp Whip Whoosh', category: 'whoosh' } as any,
            { id: 'sfx_sub_1', title: 'Low Tension Boom', category: 'bass' } as any,
          ],
          perCue: [],
          totalCatalogSize: 20,
          matchedCount: 2,
          usedFallback: false,
        }),
      },
    }
  );

  assert.equal(sfxRes.ok, true);
  assert.equal(sfxRes.response.persistedToScript, true);
  assert.equal(sfxRes.domainEvents?.some((e) => e.event === 'sfx:updated'), true);
  assert.equal(sfxRes.domainEvents?.some((e) => e.event === 'scripts:updated'), true);
  assert.equal(sfxRes.ledgerMutations?.length, 1);

  const updatedScript = await studioHelpers.getStudioRecordPayload(userId, 'scripts', 'script_target_sfx');
  assert.ok(String(updatedScript?.audioDirection || '').includes('Midnight Concrete'));
  assert.deepEqual(updatedScript?.sfxCueIds, ['sfx_whoosh_1', 'sfx_sub_1']);
});

test('Hand 4B: Anti-pollution gate blocks untested/0-metric logs, distills rules into agent_episodic_memories, injects into scriptBriefService, and emits zero-token 48h+ posted nudge', async () => {
  const userId = 'user-hand4b';
  const profileId = 'default';
  invalidateEpisodicMemoryCache(userId, profileId);
  const { supabase, tables } = createMockSupabase();

  const untestedGate = validatePerformanceLearningEligibility({
    outcome: 'untested',
    views: 150000,
  });
  assert.equal(untestedGate.eligible, false);

  const zeroMetricBangerGate = validatePerformanceLearningEligibility({
    outcome: 'banger',
    views: 0,
    likes: 0,
    comments: 0,
    creatorLesson: 'Felt great today!',
  });
  assert.equal(zeroMetricBangerGate.eligible, false);

  const blockedPersist = await distillAndPersistPerformanceRules(
    {
      userId,
      profileId,
      scriptTitle: 'Draft Only',
      outcome: 'untested',
      views: 0,
    },
    { supabase }
  );
  assert.equal(blockedPersist.ok, false);
  assert.equal(blockedPersist.skipped, true);
  assert.equal(tables.agent_episodic_memories.length, 0);

  const bangerRes = await distillAndPersistPerformanceRules(
    {
      userId,
      profileId,
      scriptId: 'scr_win_1',
      scriptTitle: 'One Light Face Ratio',
      hookText: 'Turn off your ceiling bulb right now.',
      outcome: 'banger',
      views: 245000,
      saves: 8400,
      creatorLesson: 'Immediate dark/bright switch cut in second 1 held 78% retention.',
    },
    {
      supabase,
      invokeAiFn: async () =>
        JSON.stringify([
          {
            kind: 'winning_pattern',
            ruleText: 'Open Beat 1 with an instant physical lighting switch cut inside 1.2s.',
            evidenceSummary: '245K views · 8.4K saves',
            confidence: 0.94,
            tags: ['hook', 'lighting'],
          },
        ]),
    }
  );
  assert.equal(bangerRes.ok, true);
  assert.equal(bangerRes.learnedRules.length, 1);
  assert.equal(bangerRes.learnedRules[0].kind, 'winning_pattern');
  assert.ok(bangerRes.learnedRules[0].ruleText.length <= 180);

  const flopRes = await distillAndPersistPerformanceRules(
    {
      userId,
      profileId,
      scriptId: 'scr_flop_1',
      scriptTitle: 'Three Gear Upgrades',
      hookText: 'Here are three tripod heads I bought this year.',
      outcome: 'flop',
      views: 1900,
      creatorLesson: 'Started with slow desk intro before showing final image.',
    },
    {
      supabase,
      invokeAiFn: async () =>
        JSON.stringify([
          {
            kind: 'flop_guardrail',
            ruleText: 'Never start gear videos at a static desk before showing the final shot payoff.',
            evidenceSummary: '1.9K views flop',
            confidence: 0.91,
            tags: ['hook', 'flop'],
          },
        ]),
    }
  );
  assert.equal(flopRes.ok, true);
  assert.equal(flopRes.learnedRules[0].kind, 'flop_guardrail');

  const storedRules = await listVerifiedPerformanceRules({ userId, profileId, limit: 5, supabase });
  assert.equal(storedRules.length, 2);
  const formattedBlock = formatPerformanceRulesPromptBlock(storedRules, 5);
  assert.ok(formattedBlock.includes('WINNING PATTERN'));
  assert.ok(formattedBlock.includes('FLOP GUARDRAIL'));

  let sparksPromptSeen = '';
  const sparksRes = await generateIdeaLockedBriefSparks(
    {
      userId,
      profileId,
      idea: 'Pocket RGB cube for night street portraits',
      angleKey: 'visual_proof',
    },
    {
      buildBrainContextFn: async () => buildTestBrainCtx({ userId, profileId }),
      listVerifiedPerformanceRulesFn: async () => storedRules as EpisodicMemoryRow[],
      callStructuredAiFn: async ({ prompt }) => {
        sparksPromptSeen = prompt;
        return {
          hooks: [
            'Snap pocket RGB from blackness to warm rim light at 1.0s.',
            'Show raw street shadow side vs pocket cube fill.',
            'Turn one alley bulb off before mounting the RGB cube.',
          ],
          angleSuggestions: [
            'Hold side-by-side alley portrait frame at -2 EV.',
            'Film two seconds of hand placement behind subject shoulder.',
            'Compare overhead streetlamp cast against warm rim edge.',
          ],
        };
      },
    }
  );
  assert.ok(sparksRes.hooks.length >= 3);
  assert.ok(sparksRes.angleSuggestions.length >= 3);
  assert.ok(sparksPromptSeen.includes('Open Beat 1 with an instant physical lighting switch cut'));
  assert.ok(sparksPromptSeen.includes('Never start gear videos at a static desk'));

  let scriptGenPromptSeen = '';
  const generatedScript = await generateScriptFromBrief(
    {
      userId,
      profileId,
      mode: 'from_scratch',
      targetDurationSec: 35,
      answers: {
        subject: 'Pocket RGB cube night street portrait lighting',
        personal_proof: 'Shot in downtown alley with 1% ambient light',
        viewer_takeaway: 'Keep one warm rim light behind subject',
      },
    },
    {
      buildBrainContextFn: async () => buildTestBrainCtx({ userId, profileId }),
      listVerifiedPerformanceRulesFn: async () => storedRules as EpisodicMemoryRow[],
      callStructuredAiFn: async ({ prompt }) => {
        scriptGenPromptSeen = prompt;
        return {
          title: 'Alley Neon Rim Light',
          subtitle: 'One pocket cube fixes muddy night portraits',
          episodeGoal: 'Show one concrete night rim lighting placement',
          audioDirection: 'Crisp switch click on Beat 1 over quiet alley ambience',
          studioSetup: {
            framingLighting: 'Handheld 35mm medium close, 1600 ISO, warm backlight behind shoulder',
            bRollNeeded: 'Alley brick silhouette clip',
          },
          activeOnScreenHook: 'Turn off auto flash at night.',
          hookAlternatives: ['Why your night portraits flatten out.', 'One light behind your subject beats flash.'],
          beats: [
            {
              label: 'Hook',
              startSec: 0,
              endSec: 4,
              spokenText: 'Turn off your phone flash and clip one warm cube behind your subject.',
              deliveryNote: 'Direct crisp pace',
              visualDirection: 'Snap pocket cube on at 1s mark',
              audioOrCutCue: 'Hard cut on switch click',
              onScreenText: 'Kill front flash',
            },
            {
              label: 'Setup',
              startSec: 4,
              endSec: 18,
              spokenText: 'Front flash crushes shadows and turns brick walls grey, so move the cube 45 degrees behind shoulder level.',
              deliveryNote: 'Steady walk back',
              visualDirection: 'Wide frame showing shoulder rim line',
              audioOrCutCue: 'Room tone drop',
              onScreenText: '45° rear rim',
            },
            {
              label: 'Proof',
              startSec: 18,
              endSec: 35,
              spokenText: 'Hold exposure at minus two stops and let the amber edge separate hair from the alley shadows cleanly.',
              deliveryNote: 'Grounded finish',
              visualDirection: 'Before/after split grade',
              audioOrCutCue: 'Clean cut',
              onScreenText: '-2 EV edge separation',
            },
          ],
          socialCaption: 'Save this 45-degree rear rim placement for your next night shoot.',
        };
      },
    }
  );
  assert.equal(generatedScript.validationPassed, true);
  assert.ok(scriptGenPromptSeen.includes('Open Beat 1 with an instant physical lighting switch cut'));
  assert.ok(scriptGenPromptSeen.includes('Never start gear videos at a static desk'));

  const oldPostedIso = new Date(Date.now() - 52 * 60 * 60 * 1000).toISOString();
  const studioHelpers = createStudioStoreHelpers(tables);
  await studioHelpers.upsertStudioRecord(userId, 'scripts', 'scr_posted_48h', {
    id: 'scr_posted_48h',
    title: 'Alley Rim Light Breakdown',
    pipelineStage: 'posted',
    postedAt: oldPostedIso,
    performanceLog: { outcome: 'untested', views: 0 },
  });

  tables.timeline_items.push({ id: 'tl_1', user_id: userId, status: 'upcoming' });

  const nudgeRes = await getProactiveDirectorNudges({
    userId,
    profileId,
    supabase,
    listStudioRecordsFn: studioHelpers.listStudioRecordsByCollections,
  });

  assert.equal(nudgeRes.aiCallsMade, 0);
  const logNudge = nudgeRes.nudges.find((n) => n.kind === 'log_posted_results');
  assert.ok(logNudge, 'Expected log_posted_results zero-token nudge');
  assert.equal(logNudge.scriptId, 'scr_posted_48h');
  assert.equal(logNudge.navigateTarget?.targetView, 'studio');
  assert.equal(logNudge.navigateTarget?.inspectorTab, 'results');
  assert.equal(logNudge.navigateTarget?.entityId, 'scr_posted_48h');
});
