import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  FOUR_HANDS_TOOL_DECLARATIONS,
  executeFourHandsToolCall,
  resetBootstrapCooldownForTests,
} from '../src/services/brain/fourHandsRegistry.ts';
import {
  createUndoBatchId,
  deleteAgentThread,
  dismissEpisodicMemory,
  extractAndUpsertEpisodicMemories,
  formatEpisodicMemoriesPromptBlock,
  getAgentThreadMessages,
  getProactiveDirectorNudges,
  invalidateEpisodicMemoryCache,
  listActiveEpisodicMemories,
  listAgentThreads,
  migrateLocalThreadsToCloud,
  persistChatTurnToCloud,
  recordActionLedgerBatch,
  revertActionLedgerBatch,
  upsertAgentThread,
} from '../src/services/brain/agentMemoryService.ts';
import { composePrefixCachedChatPrompt } from '../src/services/chatWindowUtils.ts';

type Row = Record<string, any>;

/**
 * Deterministic in-memory PostgREST/Supabase mock supporting:
 * - select / insert / upsert (with onConflict) / update / delete
 * - eq / is / lt / gt / gte / in / order / limit / single / maybeSingle
 * - count: 'exact', head: true
 */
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
      or(expr: string) {
        const clauses = String(expr || '')
          .split(',')
          .map((c) => c.trim())
          .filter(Boolean);
        filters.push((r) =>
          clauses.some((clause) => {
            const [col, op, rawVal] = clause.split('.');
            const num = Number(rawVal);
            const cur = Number(r[col]);
            if (op === 'gte') return !Number.isNaN(cur) && !Number.isNaN(num) && cur >= num;
            if (op === 'gt') return !Number.isNaN(cur) && !Number.isNaN(num) && cur > num;
            if (op === 'eq') return String(r[col]) === rawVal;
            return false;
          })
        );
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
        return builder;
      },
      maybeSingle() {
        singleMode = 'maybeSingle';
        return builder;
      },
      then(resolve: any, reject: any) {
        return execute().then(resolve, reject);
      },
    };
    return builder;
  }

  return {
    tables,
    supabase: {
      from: (tableName: string) => makeQuery(tableName),
    } as unknown as SupabaseClient,
  };
}

test('1. Cloud Threads & IDOR Isolation + Idempotent Local Migration (exact 1 thread, 0 duplicates)', async () => {
  const { supabase, tables } = createMockSupabase();

  // Active tool count remains strictly <= 16 (exact 16)
  assert.equal(FOUR_HANDS_TOOL_DECLARATIONS.length, 16);

  // User A creates thread and appends a full turn
  const created = await upsertAgentThread({
    userId: 'user_A',
    profileId: 'profile_main',
    title: 'Viral B-Roll Plan',
    supabase,
  });
  assert.equal(created.ok, true);
  assert.ok(created.thread?.id);

  const turn = await persistChatTurnToCloud({
    userId: 'user_A',
    profileId: 'profile_main',
    requestedThreadId: created.thread!.id,
    userText: 'Pin 3 hook ideas to my board',
    assistantText: 'Pinned 3 hook ideas to your Strategy Board.',
    undoBatchId: 'batch_test_1',
    supabase,
  });
  assert.equal(turn.threadId, created.thread!.id);

  // Reload for User A returns thread + messages with undo_batch_id
  const loadedA = await getAgentThreadMessages({
    userId: 'user_A',
    threadId: created.thread!.id,
    supabase,
  });
  assert.equal(loadedA.ok, true);
  assert.equal(loadedA.messages?.length, 2);
  assert.equal(loadedA.messages?.[1].undo_batch_id, 'batch_test_1');

  // IDOR Check: User B MUST receive 403/404 attempting to read or delete User A's thread
  const readB = await getAgentThreadMessages({
    userId: 'user_B',
    threadId: created.thread!.id,
    supabase,
  });
  assert.equal(readB.ok, false);
  assert.ok(readB.status === 403 || readB.status === 404);

  const deleteB = await deleteAgentThread({
    userId: 'user_B',
    threadId: created.thread!.id,
    supabase,
  });
  assert.equal(deleteB.ok, false);
  assert.ok(deleteB.status === 403 || deleteB.status === 404);

  // Idempotent migrate-local: calling TWICE with identical client_legacy_id creates exactly 1 thread & 0 duplicates
  const legacyPayload = [
    {
      clientLegacyId: 'agent-thread-legacy-42',
      title: 'Legacy Morning Chat',
      messages: [
        { clientMessageId: 'msg-1', role: 'user' as const, content: 'Hello legacy' },
        { clientMessageId: 'msg-2', role: 'assistant' as const, content: 'Welcome back' },
      ],
    },
  ];
  const mig1 = await migrateLocalThreadsToCloud({
    userId: 'user_A',
    profileId: 'profile_main',
    threads: legacyPayload,
    supabase,
  });
  const mig2 = await migrateLocalThreadsToCloud({
    userId: 'user_A',
    profileId: 'profile_main',
    threads: legacyPayload,
    supabase,
  });

  assert.equal(mig1.ok, true);
  assert.equal(mig2.ok, true);
  const migratedRows = tables.agent_threads.filter(
    (t) => t.user_id === 'user_A' && t.client_legacy_id === 'agent-thread-legacy-42'
  );
  assert.equal(migratedRows.length, 1, 'Duplicate thread must NOT be created on repeated migration');
  const migratedMsgs = tables.agent_messages.filter((m) => m.thread_id === migratedRows[0].id);
  assert.equal(migratedMsgs.length, 2, 'Duplicate messages must NOT be created on repeated migration');

  const listedA = await listAgentThreads({ userId: 'user_A', profileId: 'profile_main', supabase });
  assert.equal(listedA.threads.length, 2);
});

test('2. Transactional Undo: Reverse step_index Order, Idempotency, Conflict Guard, and Entity-Level studio_records Rollback', async () => {
  const { supabase, tables } = createMockSupabase();

  // Simulated studio_records store with TWO scripts (sibling must NEVER be clobbered on undo!)
  const studioScripts = new Map<string, Record<string, unknown>>([
    [
      'script_target',
      { id: 'script_target', title: 'Original Script V1', updatedAt: '2026-12-16T09:00:00.000Z' },
    ],
    [
      'script_sibling',
      { id: 'script_sibling', title: 'Sibling Script Untouched', updatedAt: '2026-12-16T09:00:00.000Z' },
    ],
  ]);

  const savedVault = new Set<string>();
  const batchId = createUndoBatchId();

  // Execute 4 real tools in one turn: board_manage pin + timeline_manage add + vault_manage save + studio_workspace_manage update
  const boardRes = await executeFourHandsToolCall(
    'board_manage',
    { action: 'pin', title: 'Hook Card 1', body: 'Pattern interrupt', groupName: 'Hooks' },
    { userId: 'user_undo', profileId: 'prof_1', userPromptText: 'Pin hook card', supabase }
  );
  const timelineRes = await executeFourHandsToolCall(
    'timeline_manage',
    { action: 'add', tabName: 'Upcoming', title: 'Film Hook Card 1', itemType: 'task' },
    { userId: 'user_undo', profileId: 'prof_1', userPromptText: 'Schedule filming', supabase }
  );
  const vaultRes = await executeFourHandsToolCall(
    'vault_manage',
    { action: 'save', shortcode: 'REEL_UNDO_01' },
    {
      userId: 'user_undo',
      profileId: 'prof_1',
      userPromptText: 'Save reel to vault',
      supabase,
      deps: {
        saveUserVaultReel: async ({ shortcode }) => {
          const code = String(shortcode || '');
          savedVault.add(code);
          tables.user_vault_reels.push({
            user_id: 'user_undo',
            shortcode: code,
            saved_from: 'brain_agent',
          });
          return { ok: true } as any;
        },
      },
    }
  );
  const studioRes = await executeFourHandsToolCall(
    'studio_workspace_manage',
    {
      action: 'update',
      id: 'script_target',
      title: 'Edited Script V2',
      beats: [{ beatNumber: 1, spokenLine: 'New opening line' }],
    },
    {
      userId: 'user_undo',
      profileId: 'prof_1',
      userPromptText: 'Update script_target to Edited Script V2',
      supabase,
      deps: {
        listStudioRecordsByCollections: async () => ({
          scripts: Array.from(studioScripts.values()),
        }),
        getStudioRecordPayload: async (_u: string, _c: string, id: string) => studioScripts.get(id) ?? null,
        upsertStudioRecord: async (_u: string, _c: string, id: string, rec: Record<string, unknown>) => {
          studioScripts.set(id, rec);
          return rec;
        },
        nowIso: () => '2026-12-16T10:00:00.000Z',
      } as any,
    }
  );

  const allMutations = [
    ...(boardRes.ledgerMutations || []),
    ...(timelineRes.ledgerMutations || []),
    ...(vaultRes.ledgerMutations || []),
    ...(studioRes.ledgerMutations || []),
  ];
  assert.equal(allMutations.length, 4);

  // Record all 4 mutations under ONE batch_id
  const recorded = await recordActionLedgerBatch({
    batchId,
    userId: 'user_undo',
    profileId: 'prof_1',
    entries: allMutations,
    supabase,
  });
  assert.equal(recorded.ok, true);
  assert.equal(recorded.recordedCount, 4);

  // Verify User B cannot undo User A's batch (IDOR check)
  const idorUndo = await revertActionLedgerBatch({
    userId: 'user_attacker',
    batchId,
    supabase,
  });
  assert.equal(idorUndo.ok, false);
  assert.ok(idorUndo.status === 403 || idorUndo.status === 404);

  // Manually edit the Strategy Board item's updated_at AFTER ledger capture to verify conflict guard!
  tables.strategy_board_items[0].updated_at = new Date(Date.now() + 60_000).toISOString();
  tables.strategy_board_items[0].title = 'User Manually Edited Title';

  // Execute Undo (strict reverse step_index: studio(3) -> vault(2) -> timeline(1) -> board(0))
  const undoOrder: string[] = [];
  const undoRes = await revertActionLedgerBatch({
    userId: 'user_undo',
    batchId,
    supabase,
    studioDeps: {
      getStudioRecordPayload: async (_u: string, _c: string, id: string) => studioScripts.get(id) ?? null,
      upsertStudioRecord: async (_u: string, _c: string, id: string, rec: Record<string, unknown>) => {
        undoOrder.push(`studio:${id}`);
        studioScripts.set(id, rec);
        return rec;
      },
      deleteStudioRecord: async (_u: string, _c: string, id: string) => {
        undoOrder.push(`studio_del:${id}`);
        studioScripts.delete(id);
        return true;
      },
    } as any,
  });

  assert.equal(undoRes.ok, true);
  assert.equal(undoRes.revertedCount, 3, 'Should revert studio, vault, and timeline while skipping conflicted board row');
  assert.equal(undoRes.skippedConflicts.length, 1, 'Conflicted board card must be reported in skippedConflicts');
  assert.equal(undoRes.skippedConflicts[0].targetTable, 'strategy_board_items');
  assert.equal(
    tables.strategy_board_items[0].title,
    'User Manually Edited Title',
    'Manually edited board card must NOT be clobbered without force=true'
  );
  assert.equal(tables.timeline_items.length, 0, 'Inserted timeline item must be deleted on undo');
  assert.equal(tables.user_vault_reels.length, 0, 'Inserted vault reel must be deleted on undo');

  // Verify entity-level studio_records rollback restored script_target AND preserved sibling script!
  assert.equal(studioScripts.get('script_target')?.title, 'Original Script V1');
  assert.equal(studioScripts.get('script_sibling')?.title, 'Sibling Script Untouched');
  assert.ok(undoOrder[0] === 'studio:script_target');
  assert.ok(undoRes.affectedDomains.includes('scripts:updated'));
  assert.ok(undoRes.affectedDomains.includes('vault:updated'));
  assert.ok(undoRes.affectedDomains.includes('timeline:updated'));

  // Force Undo reverts the remaining conflicted board item cleanly
  const forceUndo = await revertActionLedgerBatch({
    userId: 'user_undo',
    batchId,
    force: true,
    supabase,
  });
  assert.equal(forceUndo.ok, true);
  assert.equal(forceUndo.revertedCount, 1);
  assert.equal(tables.strategy_board_items.length, 0, 'force=true must revert the remaining conflicted row');

  // Idempotency: calling Undo again on a fully reverted batch returns { ok: true, alreadyReverted: true }
  const secondUndo = await revertActionLedgerBatch({
    userId: 'user_undo',
    batchId,
    supabase,
  });
  assert.equal(secondUndo.ok, true);
  assert.equal(secondUndo.alreadyReverted, true);
  assert.equal(secondUndo.revertedCount, 0);
});

test('3. Episodic Memory: Deduplication, Cap <= 8, Prefix-Cache Preservation, DNA Precedence, and Dismiss', async () => {
  const { supabase, tables } = createMockSupabase();
  invalidateEpisodicMemoryCache('user_mem', 'prof_1');

  // Extract facts twice with overlapping fact_key -> must deduplicate via upsert on (user_id, profile_id, fact_key)
  const mockAiCall = async () =>
    JSON.stringify([
      {
        category: 'creative_rejection',
        fact_key: 'avoid_fast_jump_cuts',
        fact_text: 'Dislikes hyper-fast 1-second jump cuts; prefers calm 3-second framing.',
        confidence: 0.9,
      },
      {
        category: 'shoot_schedule',
        fact_key: 'tuesday_shoot_block',
        fact_text: 'Films batch reels every Tuesday morning before 11am.',
        confidence: 0.85,
      },
    ]);

  const ext1 = await extractAndUpsertEpisodicMemories({
    userId: 'user_mem',
    profileId: 'prof_1',
    userMessage: 'Remember that I never want fast jump cuts and I shoot every Tuesday morning.',
    assistantReply: 'Got it — keeping pacing calm and aligning shoots for Tuesdays.',
    supabase,
    invokeAiFn: mockAiCall,
  });
  const ext2 = await extractAndUpsertEpisodicMemories({
    userId: 'user_mem',
    profileId: 'prof_1',
    userMessage: 'Again, never use fast jump cuts and keep Tuesday shoots.',
    assistantReply: 'Locked in.',
    supabase,
    invokeAiFn: mockAiCall,
  });

  assert.equal(ext1.upsertedCount, 2);
  assert.equal(ext2.upsertedCount, 2);
  assert.equal(tables.agent_episodic_memories.length, 2, 'Duplicate fact_keys must upsert instead of multiplying rows');

  // Add 8 more facts -> active recall MUST cap at <= 8
  for (let i = 0; i < 8; i++) {
    tables.agent_episodic_memories.push({
      id: `mem_extra_${i}`,
      user_id: 'user_mem',
      profile_id: 'prof_1',
      category: 'goal',
      fact_key: `goal_fact_${i}`,
      fact_text: `Campaign milestone #${i}`,
      confidence: 0.7,
      expires_at: new Date(Date.now() + 30 * 86400 * 1000).toISOString(),
      dismissed_at: null,
      updated_at: new Date(Date.now() - i * 1000).toISOString(),
    });
  }
  invalidateEpisodicMemoryCache('user_mem', 'prof_1');
  const active = await listActiveEpisodicMemories({
    userId: 'user_mem',
    profileId: 'prof_1',
    supabase,
  });
  assert.ok(active.length <= 8 && active.length === 8, 'Episodic recall must be capped at 8 active facts');

  // Prefix-Cache preservation check: episodic block MUST live in volatileTurnContext (contents), NOT in static systemInstruction head
  const episodicBlock = formatEpisodicMemoriesPromptBlock(active);
  assert.ok(episodicBlock.includes('explicit Creator DNA & Workspace Settings ALWAYS override'));

  const composed = composePrefixCachedChatPrompt({
    staticSystemInstruction: 'STATIC_PREFIX_HEAD_LOCKED',
    creatorProfileBlock: 'CREATOR_DNA_BLOCK',
    voiceDnaBlock: 'VOICE_DNA_BLOCK',
    activeProjectContextBlock: 'WORKSPACE_BLOCK',
    rollingSummary: '',
    recentMessages: [],
    volatileTurnContextBlock: episodicBlock,
    userMessage: 'Plan next week',
  });
  assert.ok(!composed.systemInstruction.includes('RECENT EPISODIC CREATOR NOTES'), 'Static prefix head must stay immutable');
  const contentsJson = JSON.stringify(composed.contents);
  assert.ok(contentsJson.includes('RECENT EPISODIC CREATOR NOTES'), 'Episodic memories must be appended in volatileTurnContext');

  // Dismissing a memory sets dismissed_at and removes it from active recall
  const targetId = active[0].id;
  const dismissRes = await dismissEpisodicMemory({
    userId: 'user_mem',
    memoryId: targetId,
    profileId: 'prof_1',
    supabase,
  });
  assert.equal(dismissRes.ok, true);
  const afterDismiss = await listActiveEpisodicMemories({
    userId: 'user_mem',
    profileId: 'prof_1',
    supabase,
  });
  assert.ok(!afterDismiss.some((m) => m.id === targetId), 'Dismissed memory must no longer be recalled');
});

test('4. Autopilot Cost Guardrails: Guest Warm-DB-Only (0 ScrapeCreators), Auth Confirmation + 24h Cooldown + Async Enqueue', async () => {
  resetBootstrapCooldownForTests();
  const { supabase, tables } = createMockSupabase();

  let analyzeBrandCalls = 0;
  let enqueueCalls = 0;
  let freshPullValues: boolean[] = [];

  const commonDeps = {
    serveVideoRadarV2Feed: async (params: any) => {
      freshPullValues.push(Boolean(params.freshPull));
      return {
        reels: [
          { shortcode: 'WARM_1', title: 'Warm Reel 1', creator_handle: 'creator1', views: 120000, outlier_score: 4.5 },
          { shortcode: 'WARM_2', title: 'Warm Reel 2', creator_handle: 'creator2', views: 88000, outlier_score: 3.8 },
          { shortcode: 'WARM_3', title: 'Warm Reel 3', creator_handle: 'creator3', views: 65000, outlier_score: 3.1 },
        ],
      } as any;
    },
    saveUserVaultReel: async ({ userId, shortcode }: any) => {
      tables.user_vault_reels.push({ user_id: userId, shortcode });
      return { ok: true } as any;
    },
    analyzeBrandPresence: async () => {
      analyzeBrandCalls += 1;
      return {
        status: 200 as const,
        body: {
          ok: true as const,
          analysisStatus: 'analyzed' as const,
          draftProfile: {
            brandNameOrIdentity: 'Studio Pro',
            businessModelAndOffer: 'Filmmaking coaching',
            primaryNiche: 'Filmmaking',
            secondaryNiches: ['Lighting'],
            targetAudience: 'Solo creators',
            contentOutputLanguage: 'English',
            voiceAndTone: 'Direct',
            detectedFormats: ['talking_head'],
            topWinnerHighlights: [],
            confidence: 'high',
            evidenceSummary: 'Public profile analyzed',
          },
        },
      } as any;
    },
    enqueueNicheLearningJob: async () => {
      enqueueCalls += 1;
      // Simulate slow background job to prove bootstrap_workspace returns in <200ms without awaiting it!
      await new Promise((r) => setTimeout(r, 350));
      return { ok: true, created: true } as any;
    },
  };

  // 4a. Guest user with handleOrUrl: MUST stay strictly warm-DB-only (0 live ScrapeCreators calls, freshPull=false)
  const guestRes = await executeFourHandsToolCall(
    'niche_and_onboarding_engine',
    { action: 'bootstrap_workspace', niche: 'Coffee Filmmaking', handleOrUrl: '@guestcreator' },
    {
      userId: 'guest_session_1',
      profileId: 'default',
      isAuthenticated: false,
      userPromptText: 'Launch my Starter War Room',
      supabase,
      deps: commonDeps,
    }
  );
  assert.equal(guestRes.ok, true);
  assert.equal(analyzeBrandCalls, 0, 'Guest must NEVER trigger live brand scraping');
  assert.equal(enqueueCalls, 0, 'Guest must NEVER trigger background Niche Learner scraping');
  assert.equal(guestRes.response.liveScrapeStatus, 'guest_warm_db_only');
  assert.deepEqual(freshPullValues, [false], 'Warm-DB-first must pass freshPull: false');
  assert.ok((guestRes.ledgerMutations?.length || 0) >= 7, 'Starter War Room must record reversible ledger batch (3 vault + 3 board + 1 timeline)');

  // 4b. Authenticated user WITH handleOrUrl but WITHOUT confirmation: MUST return pendingConfirmation (0 live scrapes)
  const unconfirmedAuth = await executeFourHandsToolCall(
    'niche_and_onboarding_engine',
    { action: 'bootstrap_workspace', niche: 'Filmmaking', handleOrUrl: '@realcreator' },
    {
      userId: 'auth_user_1',
      profileId: 'prof_1',
      isAuthenticated: true,
      userPromptText: 'Analyze @realcreator and launch my Starter War Room',
      supabase,
      deps: commonDeps,
    }
  );
  assert.equal(unconfirmedAuth.response.requiresConfirmation, true);
  assert.ok(unconfirmedAuth.pendingConfirmation);
  assert.equal(analyzeBrandCalls, 0);

  // 4c. Authenticated user WITH confirmation: runs analyzeBrandPresence, enqueues asynchronously (<200ms), NEVER overwrites DNA
  const startMs = Date.now();
  const confirmedAuth = await executeFourHandsToolCall(
    'niche_and_onboarding_engine',
    { action: 'bootstrap_workspace', niche: 'Filmmaking', handleOrUrl: '@realcreator', confirmed: true },
    {
      userId: 'auth_user_1',
      profileId: 'prof_1',
      isAuthenticated: true,
      userPromptText: 'Confirmed: analyze @realcreator and launch Starter War Room',
      supabase,
      deps: commonDeps,
    }
  );
  const elapsedMs = Date.now() - startMs;
  assert.equal(confirmedAuth.ok, true);
  assert.equal(confirmedAuth.response.dnaOverwritten, false);
  assert.equal(confirmedAuth.response.nicheLearningQueued, true);
  assert.equal(analyzeBrandCalls, 1);
  assert.ok(elapsedMs < 200, `Expected fire-and-forget enqueue <200ms, got ${elapsedMs}ms`);

  // 4d. 24-hour cooldown: immediate 2nd confirmed live scrape for same (userId, profileId) skips live scrape!
  const cooldownRes = await executeFourHandsToolCall(
    'niche_and_onboarding_engine',
    { action: 'bootstrap_workspace', niche: 'Filmmaking', handleOrUrl: '@realcreator', confirmed: true },
    {
      userId: 'auth_user_1',
      profileId: 'prof_1',
      isAuthenticated: true,
      userPromptText: 'Run it again',
      supabase,
      deps: commonDeps,
    }
  );
  assert.equal(cooldownRes.ok, true);
  assert.equal(cooldownRes.response.liveScrapeStatus, 'cooldown_24h');
  assert.equal(analyzeBrandCalls, 1, '24h cooldown must prevent repeat live scrape');
});

test('5. Zero-Token Proactive Director Nudges: <150ms, 0 AI calls, 0 ScrapeCreators calls, <= 3 contextual chips', async () => {
  const { supabase } = createMockSupabase({
    user_tracked_channels: [{ user_id: 'user_proactive', creator_handle: 'competitor_ace' }],
    global_reels: [
      {
        shortcode: 'OUTLIER_99',
        title: '3 Camera Angles That Doubled Watch Time',
        creator_handle: 'competitor_ace',
        views: 420000,
        outlier_score: 6.4,
        video_format: 'cinematic_broll',
        created_at: new Date().toISOString(),
      },
    ],
    user_radar_taste: [
      {
        user_id: 'user_proactive',
        profile_id: 'prof_1',
        summary: { topFormats: ['cinematic_broll'], topAngles: ['lighting'] },
      },
    ],
    timeline_items: [],
    strategy_board_items: [{ id: 'b1', user_id: 'user_proactive', profile_id: 'prof_1' }],
  });

  const t0 = Date.now();
  const res = await getProactiveDirectorNudges({
    userId: 'user_proactive',
    profileId: 'prof_1',
    nicheHint: 'Filmmaking',
    supabase,
  });
  const elapsed = Date.now() - t0;

  assert.equal(res.ok, true);
  assert.equal(res.aiCallsUsed, 0);
  assert.equal(res.scrapeCreatorsCallsUsed, 0);
  assert.ok(elapsed < 150, `Proactive nudges took ${elapsed}ms, expected <150ms`);
  assert.ok(res.nudges.length >= 1 && res.nudges.length <= 3);
  assert.equal(res.nudges[0].kind, 'competitor_breakout');
  assert.ok(res.nudges.some((n) => n.kind === 'stalled_drafts' || n.kind === 'taste_radar_match'));

  // Brand-new empty workspace should surface the 1-tap Starter War Room nudge!
  const { supabase: emptyDb } = createMockSupabase();
  const emptyRes = await getProactiveDirectorNudges({
    userId: 'brand_new_user',
    profileId: 'default',
    nicheHint: 'Fitness',
    supabase: emptyDb,
  });
  assert.equal(emptyRes.ok, true);
  assert.ok(emptyRes.nudges.length <= 3);
  assert.ok(
    emptyRes.nudges.some((n) => n.kind === 'starter_war_room'),
    'Empty workspace should surface Launch Starter War Room nudge'
  );
});
