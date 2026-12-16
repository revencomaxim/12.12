import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import type { AddressInfo } from 'node:net';
import {
  buildDnaEnvelope,
  formatDnaEnvelopeBlock,
  invalidateDnaEnvelopeCache,
} from './dnaEnvelopeService';
import {
  ECOSYSTEM_BRAIN_TOOL_DECLARATIONS,
  MAX_BRAIN_TOOL_CALLS,
  executeBrainToolCall,
} from './agentBrainTools';
import {
  clearTimelineMemoryFallback,
  createTimelineItemsRouter,
} from '../routes/timelineItemsRoutes';
import {
  clearLinkedAssets,
  emitActionsExecutedEvents,
  getLinkedAssets,
  getLiveWorkspaceState,
  linkAssetToAgent,
  recordRecentWorkspaceAction,
  subscribeEcosystemEvent,
  updateLiveWorkspaceState,
} from '../utils/ecosystemBus';

test('Immune System: buildDnaEnvelope injects TIER 3 Brand DNA + Hard Anti-Drift Rule + TIER 1 > 2 > 3 priority', async () => {
  invalidateDnaEnvelopeCache('test-filmmaker');
  const envelope = await buildDnaEnvelope('test-filmmaker', {
    supabase: null,
    loadCloudSqlProfile: async () => null,
    fallbackBrandDna: {
      brandName: 'Revenco Film',
      handle: '@revenco.film',
      niche: 'Cinematic filmmaking, iPhone lighting & solo storytelling',
      corePillars: ['Lighting setups', 'Color grading', 'Solo camera movement'],
      toneOfVoice: 'Calm, sharp director speaking directly to indie creators.',
      targetAudience: 'Solo filmmakers and visual storytellers',
      negativeFilter: 'No hype-bro hooks, no crypto, no dropshipping clichés',
    },
  });

  assert.equal(envelope.brandName, 'Revenco Film');
  assert.match(envelope.promptBlock, /TIER 3 — GLOBAL BRAND DNA ENVELOPE/i);
  assert.match(envelope.promptBlock, /HARD ANTI-DRIFT RULE/i);
  assert.match(envelope.promptBlock, /TIER 1 \(Current Chat Instruction\) > TIER 2/i);
  assert.match(envelope.promptBlock, /Cinematic filmmaking/i);
  assert.match(envelope.promptBlock, /No hype-bro hooks/i);

  const formatted = formatDnaEnvelopeBlock({
    brandName: 'Revenco Film',
    handle: '@revenco.film',
    niche: 'Solo filmmaking',
    corePillars: ['Lighting'],
    voiceAndPerspective: 'Direct',
    targetAudience: 'Creators',
    offersAndProducts: 'LUT Pack',
    negativeFilter: 'No clickbait',
    source: 'request',
  });
  assert.match(formatted, /LUT Pack/);
});

test('Brain Declarations: exposes all 6 Ecosystem tools (including search_videoradar) and caps calls at 5 per turn', () => {
  assert.equal(MAX_BRAIN_TOOL_CALLS, 5);
  const names = ECOSYSTEM_BRAIN_TOOL_DECLARATIONS.map((d) => d.name).sort();
  assert.deepEqual(names, [
    'add_to_timeline',
    'fetch_workspace_asset',
    'inspect_reel',
    'pin_to_board',
    'search_videoradar',
    'write_to_script_studio',
  ]);
});

test('Brain Tool inspect_reel: uses cached transcript without triggering external calls when cached', async () => {
  let inspectCalled = 0;
  const result = await executeBrainToolCall(
    'inspect_reel',
    {
      shortcode_or_url: 'https://www.instagram.com/reel/DAbc123XYZ/',
      mode: 'transcript_only',
    },
    {
      userId: 'user-a',
      supabase: null,
      deps: {
        inspectTranscript: async (shortcode) => {
          inspectCalled += 1;
          assert.equal(shortcode, 'DAbc123XYZ');
          return {
            transcript: 'Stop using softboxes at eye level. Move your key light 45 degrees up.',
            cached: true,
            creatorHandle: 'revenco.film',
            title: 'One-Light Cinema Setup',
          };
        },
      },
    }
  );

  assert.equal(inspectCalled, 1);
  assert.equal(result.toolResponse.ok, true);
  assert.equal(result.toolResponse.cached, true);
  assert.match(String(result.toolResponse.transcript), /45 degrees up/);
  assert.equal(result.receipt?.toolName, 'inspect_reel');
  assert.equal(result.receipt?.cached, true);
});

test('Brain Tool fetch_workspace_asset: searches internal snapshot with 0 external calls', async () => {
  const result = await executeBrainToolCall(
    'fetch_workspace_asset',
    {
      asset_type: 'script',
      query: 'One-Light',
    },
    {
      userId: 'user-a',
      supabase: null,
      workspaceSnapshotData: {
        scripts: [
          {
            id: 'script-1',
            title: 'One-Light Setup Breakdown',
            format: 'talking_head',
            spokenScript: 'Here is how one soft light beats a 3-light studio.',
          },
          {
            id: 'script-2',
            title: 'Color Grading Myths',
            format: 'voiceover_broll',
            spokenScript: 'Stop crushing your blacks.',
          },
        ],
      },
    }
  );

  assert.equal(result.toolResponse.ok, true);
  assert.equal(result.toolResponse.external_api_calls, 0);
  const matches = result.toolResponse.matches as Array<{ id: string; title: string }>;
  assert.equal(matches.length, 1);
  assert.equal(matches[0].id, 'script-1');
});

test('Brain Tool add_to_timeline: auto-creates custom "Inspiration" tab and returns timeline:updated receipt', async () => {
  clearTimelineMemoryFallback();
  const result = await executeBrainToolCall(
    'add_to_timeline',
    {
      tab_name: 'Inspiration',
      item_type: 'reel',
      title: 'One-Light Hook Reference',
      ref_shortcode: 'DAbc123XYZ',
      payload: {
        transcript: 'Move your key light 45 degrees up and turn off the ceiling bulbs.',
      },
    },
    {
      userId: 'user-a',
      supabase: null,
    }
  );

  assert.equal(result.toolResponse.ok, true);
  assert.equal(result.receipt?.toolName, 'add_to_timeline');
  assert.equal(result.receipt?.tabName, 'Inspiration');
  assert.equal(result.receipt?.targetView, 'home');
  assert.equal(result.receipt?.domainEvent, 'timeline:updated');
});

test('Brain Tool write_to_script_studio: preserves 100% verbatim full_spoken_script and talking_head format', async () => {
  const verbatim =
    'Everyone tells you to buy a more expensive camera. That advice is backwards. Turn off your overhead lights, put one window to your left, and watch what happens to skin tones.';

  const result = await executeBrainToolCall(
    'write_to_script_studio',
    {
      title: 'Why Lighting Beats Expensive Cameras',
      format: 'talking_head',
      full_spoken_script: verbatim,
      sections: [
        {
          heading: 'Hook',
          timecode: '0:00–0:06',
          spoken: 'Everyone tells you to buy a more expensive camera. That advice is backwards.',
        },
        {
          heading: 'Body',
          timecode: '0:06–0:20',
          spoken:
            'Turn off your overhead lights, put one window to your left, and watch what happens to skin tones.',
        },
      ],
    },
    {
      userId: 'user-a',
      supabase: null,
    }
  );

  assert.equal(result.toolResponse.ok, true);
  assert.equal(result.toolResponse.format, 'talking_head');
  assert.equal(result.receipt?.toolName, 'write_to_script_studio');
  assert.equal(result.receipt?.targetView, 'studio');
  assert.equal(result.receipt?.domainEvent, 'scripts:updated');
  assert.equal(result.receipt?.typedScript?.full_spoken_script, verbatim);
  assert.equal(result.receipt?.scriptBlueprint?.productionFormat, 'talking_head');
  assert.ok(result.receipt?.scriptBlueprint?.timeline.length === 2);
});

test('Timeline CRUD Router: enforces auth + user scoping and persists custom tabs', async () => {
  clearTimelineMemoryFallback();
  const app = express();
  app.use(express.json());
  app.use(
    createTimelineItemsRouter({
      getSupabase: () => null,
      authMiddleware: async (req, res, next) => {
        const actorHeader = String(req.headers['x-test-user'] || '').trim();
        if (!actorHeader) {
          res.status(401).json({ error: 'Unauthorized' });
          return;
        }
        (req as any).verifiedActor = { id: actorHeader, isGuest: false };
        next();
      },
    })
  );

  const server = app.listen(0);
  const { port } = server.address() as AddressInfo;
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    // 1. Unauthenticated rejected
    const unauth = await fetch(`${baseUrl}/api/timeline/items`);
    assert.equal(unauth.status, 401);

    // 2. User A creates item inside custom "Inspiration" tab
    const createResp = await fetch(`${baseUrl}/api/timeline/items`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-test-user': 'user-alpha' },
      body: JSON.stringify({
        tab_name: 'Inspiration',
        item_type: 'reel',
        title: 'Anamorphic Night Walk',
        ref_shortcode: 'REEL999',
        payload: { transcript: 'Shoot at ISO 800 under sodium streetlamps.' },
      }),
    });
    assert.equal(createResp.status, 201);
    const created = (await createResp.json()) as { item: { id: string; tab_name: string } };
    assert.equal(created.item.tab_name, 'Inspiration');

    // 3. User A lists tabs & items
    const listA = await fetch(`${baseUrl}/api/timeline/items`, {
      headers: { 'x-test-user': 'user-alpha' },
    });
    assert.equal(listA.status, 200);
    const dataA = (await listA.json()) as { items: Array<{ id: string }>; tabs: string[] };
    assert.equal(dataA.items.length, 1);
    assert.ok(dataA.tabs.includes('Inspiration'));

    // 4. User B cannot see or mutate User A's item
    const listB = await fetch(`${baseUrl}/api/timeline/items`, {
      headers: { 'x-test-user': 'user-beta' },
    });
    const dataB = (await listB.json()) as { items: Array<{ id: string }> };
    assert.equal(dataB.items.length, 0);

    const patchByB = await fetch(`${baseUrl}/api/timeline/items/${created.item.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', 'x-test-user': 'user-beta' },
      body: JSON.stringify({ status: 'done' }),
    });
    assert.equal(patchByB.status, 404);

    // 5. User A marks done and deletes
    const patchByA = await fetch(`${baseUrl}/api/timeline/items/${created.item.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', 'x-test-user': 'user-alpha' },
      body: JSON.stringify({ status: 'done' }),
    });
    assert.equal(patchByA.status, 200);
    const patched = (await patchByA.json()) as { item: { status: string } };
    assert.equal(patched.item.status, 'done');

    const delByA = await fetch(`${baseUrl}/api/timeline/items/${created.item.id}`, {
      method: 'DELETE',
      headers: { 'x-test-user': 'user-alpha' },
    });
    assert.equal(delByA.status, 200);
  } finally {
    server.close();
  }
});

test('Nervous System: liveWorkspaceState & domain Event Bus operate without wiping Phase B linkedAssets', () => {
  clearLinkedAssets();
  linkAssetToAgent(
    { id: 'DReel123', type: 'reel', title: 'Pinned Cinema Reel', shortcode: 'DReel123' },
    { silent: true }
  );
  assert.equal(getLinkedAssets().length, 1);

  updateLiveWorkspaceState({
    activePage: 'schedule',
    activeReelShortcode: 'DReel123',
    selectedBoardCardIds: ['card-1', 'card-2', 'card-1'],
    activeScriptId: 'script-42',
    activeTimelineTab: 'Inspiration',
  });
  for (let i = 1; i <= 7; i += 1) {
    recordRecentWorkspaceAction(`Action ${i}`);
  }

  const snap = getLiveWorkspaceState();
  assert.equal(snap.activePage, 'schedule');
  assert.equal(snap.activeReelShortcode, 'DReel123');
  assert.deepEqual(snap.selectedBoardCardIds, ['card-1', 'card-2']);
  assert.equal(snap.activeScriptId, 'script-42');
  assert.equal(snap.activeTimelineTab, 'Inspiration');
  assert.equal(snap.recentActions.length, 5);
  assert.equal(snap.recentActions[0], 'Action 3');
  assert.equal(snap.recentActions[4], 'Action 7');

  // Linked assets MUST remain untouched!
  assert.equal(getLinkedAssets().length, 1);
  assert.equal(getLinkedAssets()[0].id, 'DReel123');

  // Domain events fire cleanly from Action Receipts
  const received: string[] = [];
  const unsubBoard = subscribeEcosystemEvent('board:updated', () => received.push('board'));
  const unsubTimeline = subscribeEcosystemEvent('timeline:updated', (e) =>
    received.push(`timeline:${e.tabName || ''}`)
  );
  const unsubScripts = subscribeEcosystemEvent('scripts:updated', () => received.push('scripts'));

  emitActionsExecutedEvents([
    {
      id: 'r1',
      toolName: 'pin_to_board',
      label: 'Pinned to Board → Inspiration',
      targetView: 'aiboard',
      groupName: 'Inspiration',
      domainEvent: 'board:updated',
    },
    {
      id: 'r2',
      toolName: 'add_to_timeline',
      label: 'Added to Timeline → Inspiration',
      targetView: 'home',
      tabName: 'Inspiration',
      domainEvent: 'timeline:updated',
    },
    {
      id: 'r3',
      toolName: 'write_to_script_studio',
      label: 'Saved to Script Studio → New Hook',
      targetView: 'studio',
      domainEvent: 'scripts:updated',
    },
  ]);

  unsubBoard();
  unsubTimeline();
  unsubScripts();

  assert.deepEqual(received, ['board', 'timeline:Inspiration', 'scripts']);
  clearLinkedAssets();
});

test('Timeline CRUD Router: persists directly to Supabase schema (profile_id, notes, ref_id, scheduled_date) even before tab_name column exists', async () => {
  clearTimelineMemoryFallback();

  // Simulated live Supabase `public.timeline_items` table WITHOUT `tab_name` column:
  // Columns: id, user_id, profile_id, title, notes, status, item_type, ref_id, ref_shortcode, scheduled_for, scheduled_date, payload, created_at, updated_at
  const LIVE_COLUMNS = new Set([
    'id',
    'user_id',
    'profile_id',
    'title',
    'notes',
    'status',
    'item_type',
    'ref_id',
    'ref_shortcode',
    'scheduled_for',
    'scheduled_date',
    'payload',
    'created_at',
    'updated_at',
  ]);
  const storedRows: Array<Record<string, unknown>> = [];

  const mockSupabase = {
    from(table: string) {
      assert.equal(table, 'timeline_items');
      const state: {
        op: 'select' | 'insert' | 'update' | 'delete';
        filters: Array<[string, unknown]>;
        payload?: Record<string, unknown>;
        wantSingle?: boolean;
      } = { op: 'select', filters: [] };

      const builder: any = {
        select() {
          return builder;
        },
        insert(row: Record<string, unknown>) {
          state.op = 'insert';
          state.payload = { ...row };
          return builder;
        },
        update(patch: Record<string, unknown>) {
          state.op = 'update';
          state.payload = { ...patch };
          return builder;
        },
        delete() {
          state.op = 'delete';
          return builder;
        },
        eq(col: string, val: unknown) {
          state.filters.push([col, val]);
          return builder;
        },
        order() {
          return builder;
        },
        single() {
          state.wantSingle = true;
          return builder.then();
        },
        maybeSingle() {
          state.wantSingle = true;
          return builder.then();
        },
        then(onFulfilled?: (v: any) => any, onRejected?: (e: any) => any) {
          const exec = async () => {
            for (const [col] of state.filters) {
              if (!LIVE_COLUMNS.has(col)) {
                return {
                  data: null,
                  error: { code: '42703', message: `column timeline_items.${col} does not exist` },
                };
              }
            }
            if (state.op === 'insert' && state.payload) {
              for (const k of Object.keys(state.payload)) {
                if (!LIVE_COLUMNS.has(k)) {
                  return {
                    data: null,
                    error: { code: '42703', message: `column "${k}" of relation "timeline_items" does not exist` },
                  };
                }
              }
              const inserted = { ...state.payload };
              storedRows.push(inserted);
              return { data: inserted, error: null };
            }
            if (state.op === 'select') {
              const matched = storedRows.filter((r) =>
                state.filters.every(([c, v]) => r[c] === v)
              );
              return { data: state.wantSingle ? matched[0] || null : matched, error: null };
            }
            if (state.op === 'update' && state.payload) {
              for (const k of Object.keys(state.payload)) {
                if (!LIVE_COLUMNS.has(k)) {
                  return {
                    data: null,
                    error: { code: '42703', message: `column "${k}" of relation "timeline_items" does not exist` },
                  };
                }
              }
              const idx = storedRows.findIndex((r) =>
                state.filters.every(([c, v]) => r[c] === v)
              );
              if (idx < 0) return { data: null, error: null };
              storedRows[idx] = { ...storedRows[idx], ...state.payload };
              return { data: storedRows[idx], error: null };
            }
            if (state.op === 'delete') {
              const idx = storedRows.findIndex((r) =>
                state.filters.every(([c, v]) => r[c] === v)
              );
              if (idx < 0) return { data: null, error: null };
              const [removed] = storedRows.splice(idx, 1);
              return { data: { id: removed.id }, error: null };
            }
            return { data: null, error: null };
          };
          return exec().then(onFulfilled, onRejected);
        },
      };
      return builder;
    },
  };

  const app = express();
  app.use(express.json());
  app.use(
    createTimelineItemsRouter({
      getSupabase: () => mockSupabase as any,
      authMiddleware: async (req, _res, next) => {
        (req as any).verifiedActor = { id: 'supa-user-1', isGuest: false };
        next();
      },
    })
  );

  const server = app.listen(0);
  const { port } = server.address() as AddressInfo;
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    const createResp = await fetch(`${baseUrl}/api/timeline/items`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        profile_id: 'prof-main',
        tab_name: 'Inspiration',
        item_type: 'reel',
        title: 'Handheld Window Light Study',
        notes: 'Shoot at 45 degrees',
        ref_id: 'ref-88',
        ref_shortcode: 'LIVE88',
        scheduled_date: '2026-12-20',
        payload: { transcript: 'Turn off ceiling lights first.' },
      }),
    });
    assert.equal(createResp.status, 201);
    const created = (await createResp.json()) as any;
    assert.equal(created.storage, 'supabase');
    assert.equal(created.item.tab_name, 'Inspiration');
    assert.equal(created.item.profile_id, 'prof-main');
    assert.equal(created.item.notes, 'Shoot at 45 degrees');
    assert.equal(created.item.ref_id, 'ref-88');
    assert.equal(created.item.scheduled_date, '2026-12-20');
    assert.equal(created.item.payload.transcript, 'Turn off ceiling lights first.');
    assert.equal(created.item.payload._tab_name, undefined);

    // Filter by ?tab=Inspiration must succeed against Supabase without column 42703 failure
    const listResp = await fetch(`${baseUrl}/api/timeline/items?tab=Inspiration`);
    assert.equal(listResp.status, 200);
    const listJson = (await listResp.json()) as any;
    assert.equal(listJson.storage, 'supabase');
    assert.equal(listJson.items.length, 1);
    assert.equal(listJson.items[0].tab_name, 'Inspiration');
    assert.ok(listJson.tabs.includes('Inspiration'));

    // Move item to a new custom tab + mark done via PATCH
    const patchResp = await fetch(`${baseUrl}/api/timeline/items/${created.item.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ tab_name: 'Filming Ready', status: 'done' }),
    });
    assert.equal(patchResp.status, 200);
    const patchedJson = (await patchResp.json()) as any;
    assert.equal(patchedJson.storage, 'supabase');
    assert.equal(patchedJson.item.tab_name, 'Filming Ready');
    assert.equal(patchedJson.item.status, 'done');

    const delResp = await fetch(`${baseUrl}/api/timeline/items/${created.item.id}`, {
      method: 'DELETE',
    });
    assert.equal(delResp.status, 200);
    const delJson = (await delResp.json()) as any;
    assert.equal(delJson.storage, 'supabase');
    assert.equal(storedRows.length, 0);
  } finally {
    server.close();
  }
});
