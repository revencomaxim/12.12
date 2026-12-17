import test from 'node:test';
import assert from 'node:assert/strict';
import {
  FOUR_HANDS_TOOL_DECLARATIONS,
  FOUR_HANDS_TOOL_NAMES,
  executeFourHandsToolCall,
  shouldEscalateToHydrogenSynthesis,
} from '../src/services/brain/fourHandsRegistry.ts';
import {
  TIER_1_HEAVY_MODEL,
  TIER_2_CREATIVE_MODEL,
  executeRoutedGenerateContentStream,
  runTwoTierFourHandsAgentTurn,
} from '../src/services/aiRouter.ts';
import {
  buildBrainContext,
  compileBrainPromptBlock,
  invalidateBrainCache,
} from './creatorBrain.ts';
import {
  dispatchAgentUiCommand,
  emitEcosystemEvent,
  getLiveWorkspaceState,
  resetEcosystemBusState,
  subscribeAgentUiCommand,
  subscribeEcosystemEvent,
  updateLiveWorkspaceState,
  type AgentUiCommand,
  type EcosystemDomainEventPayload,
} from '../src/utils/ecosystemBus.ts';

test('1. Unified Four-Hands registry exports exactly 16 orthogonal tools with zero legacy duplicates', () => {
  assert.equal(FOUR_HANDS_TOOL_DECLARATIONS.length, 16);
  assert.equal(FOUR_HANDS_TOOL_NAMES.length, 16);

  const names = FOUR_HANDS_TOOL_DECLARATIONS.map((d) => String(d.name || ''));
  assert.equal(new Set(names).size, 16, 'All 16 tool names must be unique');
  assert.ok(!names.includes('execute_workspace_actions'), 'Legacy execute_workspace_actions must be retired');
  assert.ok(!names.includes('create_script'), 'Legacy create_script must be consolidated into studio_workspace_manage');
  assert.ok(!names.includes('pin_to_board'), 'Legacy pin_to_board must be consolidated into board_manage');
  assert.ok(names.includes('studio_workspace_manage'));
  assert.ok(names.includes('ui_pilot_command'));
  assert.ok(names.includes('sfx_match_and_search'));
  assert.ok(names.includes('radar_taste_calibrate'));
  assert.ok(names.includes('image_notes_manage'));
  assert.ok(names.includes('niche_and_onboarding_engine'));
});

test('2. studio_workspace_manage enforces write-intent guard, protected shot/edited/posted confirmation, and Filming Mode + SFX sync', async () => {
  const persistedRecords = new Map<string, Record<string, unknown>>();
  persistedRecords.set('script_shot_1', {
    id: 'script_shot_1',
    title: 'Morning Lighting Setup',
    pipelineStage: 'shot',
    beats: [{ beatNumber: 1, spokenLine: 'Original line' }],
  });

  const emittedEvents: EcosystemDomainEventPayload[] = [];
  const emittedUi: AgentUiCommand[] = [];

  const deps = {
    listStudioRecordsByCollections: async () => ({
      scripts: Array.from(persistedRecords.values()),
    }),
    getStudioRecordPayload: async (_uid: string, _col: string, id: string) =>
      persistedRecords.get(id) ?? null,
    upsertStudioRecord: async (_uid: string, _col: string, id: string, rec: Record<string, unknown>) => {
      persistedRecords.set(id, rec);
      return rec;
    },
    nowIso: () => '2026-12-16T12:00:00.000Z',
  } as any;

  // 2a. Conversational hook brainstorming must stay read-only (blocked by classifyScriptWriteIntent)
  const blockedRes = await executeFourHandsToolCall(
    'studio_workspace_manage',
    {
      action: 'create',
      title: 'Accidental Hook Draft',
      beats: [{ beatNumber: 1, spokenLine: 'Test hook' }],
    },
    {
      userId: 'user_abc',
      profileId: 'profile_1',
      userPromptText: 'Give me 3 hook ideas for morning lighting',
      deps,
    }
  );
  assert.equal(blockedRes.ok, false);
  assert.equal(blockedRes.response.blockedByWriteGuard, true);

  // 2b. Overwriting a "shot" script requires explicit confirmation without mutating
  const confirmRes = await executeFourHandsToolCall(
    'studio_workspace_manage',
    {
      action: 'update',
      id: 'script_shot_1',
      title: 'Morning Lighting Setup',
      beats: [{ beatNumber: 1, spokenLine: 'Rewritten line' }],
    },
    {
      userId: 'user_abc',
      profileId: 'profile_1',
      userPromptText: 'Update Morning Lighting Setup with a tighter hook',
      deps,
    }
  );
  assert.equal(confirmRes.response.requiresConfirmation, true);
  assert.ok(confirmRes.pendingConfirmation, 'Must return pending confirmation card for shot script');
  assert.equal(
    (persistedRecords.get('script_shot_1') as any).beats[0].spokenLine,
    'Original line',
    'Protected script must NOT be overwritten before confirmation'
  );

  // 2c. Explicit script creation with beat-level sfxCueIds + sendToFilmingMode emits scripts:updated, sfx:updated, and navigate filming UI command
  const createRes = await executeFourHandsToolCall(
    'studio_workspace_manage',
    {
      action: 'create',
      title: 'Cinematic Coffee B-Roll',
      targetLength: '30s',
      sendToFilmingMode: true,
      beats: [
        {
          beatNumber: 1,
          timeRange: '0s-5s',
          spokenLine: 'Stop filming coffee from eye level.',
          visualCue: 'Low-angle pour shot',
          sfxCueIds: ['sfx_whoosh_01', 'sfx_riser_02'],
        },
      ],
    },
    {
      userId: 'user_abc',
      profileId: 'profile_1',
      userPromptText: 'Create a new script in Script Studio for Cinematic Coffee B-Roll and send to Filming Mode',
      onDomainEvent: (ev) => emittedEvents.push(ev),
      onUiCommand: (cmd) => emittedUi.push(cmd),
      deps,
    }
  );

  assert.equal(createRes.ok, true);
  assert.equal(createRes.response.sentToFilmingMode, true);
  assert.equal(createRes.response.attachedSfxCueCount, 2);
  assert.ok(emittedEvents.some((e) => e.event === 'scripts:updated' && e.updatedAt === '2026-12-16T12:00:00.000Z'));
  assert.ok(emittedEvents.some((e) => e.event === 'sfx:updated' && e.sfxCueIds?.includes('sfx_whoosh_01')));
  assert.ok(
    emittedUi.some(
      (c) => c.command === 'navigate' && c.targetView === 'studio' && c.studioMode === 'filming'
    )
  );
  assert.ok(createRes.receipt?.undoMeta?.kind === 'script_delete');
});

test('3. Strict server-side (userId, profileId) scoping & zero cross-user Vault leak', async () => {
  const capturedVaultUserIds: string[] = [];
  const vaultEmptyRes = await executeFourHandsToolCall(
    'vault_manage',
    {
      action: 'list',
      // Attempted LLM spoofing must be completely stripped and ignored
      userId: 'victim_user_999',
      profileId: 'victim_profile_999',
    },
    {
      userId: 'verified_user_123',
      profileId: 'verified_profile_A',
      userPromptText: 'Show my saved vault reels',
      supabase: null,
      deps: {
        listUserVaultShortcodes: async (uid: string) => {
          capturedVaultUserIds.push(uid);
          return new Map<string, string>();
        },
      },
    }
  );

  assert.equal(vaultEmptyRes.ok, true);
  assert.deepEqual(capturedVaultUserIds, ['verified_user_123']);
  assert.equal(vaultEmptyRes.response.count, 0);
  assert.deepEqual(vaultEmptyRes.response.reels, []);

  // Verify board_manage pins with server-verified userId & profileId even when LLM passes spoofed IDs
  const insertedBoardRows: Array<Record<string, unknown>> = [];
  const mockSupabase = {
    from: () => ({
      insert: async (row: Record<string, unknown>) => {
        insertedBoardRows.push(row);
        return { error: null };
      },
    }),
  } as any;

  const pinRes = await executeFourHandsToolCall(
    'board_manage',
    {
      action: 'pin',
      title: 'Hook Benchmark',
      body: '3-second visual interrupt',
      groupName: 'Hooks',
      userId: 'spoofed_user',
      profileId: 'spoofed_profile',
    },
    {
      userId: 'verified_user_123',
      profileId: 'verified_profile_A',
      userPromptText: 'Pin Hook Benchmark to my Strategy Board',
      supabase: mockSupabase,
    }
  );

  assert.equal(pinRes.ok, true);
  assert.equal(insertedBoardRows.length, 1);
  assert.equal(insertedBoardRows[0].user_id, 'verified_user_123');
  assert.equal(insertedBoardRows[0].profile_id, 'verified_profile_A');
  assert.ok(pinRes.domainEvents?.some((e) => e.event === 'board:updated' && e.highlightIds?.length === 1));
});

test('4. Previously blind modules: SFX, Radar Taste DNA calibration, Image Notes, Niche Learning, and Custom Agent Skills', async () => {
  // 4a. SFX match + attach emits sfx:updated
  const sfxRes = await executeFourHandsToolCall(
    'sfx_match_and_search',
    {
      cues: ['cinematic riser', 'camera shutter'],
      attachToScriptId: 'script_42',
    },
    {
      userId: 'user_1',
      profileId: 'prof_1',
      userPromptText: 'Match sound effects for my edit',
      deps: {
        matchSfxForCues: async () =>
          ({
            catalogCount: 80,
            matches: [{ cue: 'cinematic riser', results: [{ id: 'sfx_riser_1', title: 'Deep Riser' }] }],
            recommended: [{ id: 'sfx_riser_1', title: 'Deep Riser', category: 'risers', duration_ms: 1400 }],
          }) as any,
      },
    }
  );
  assert.equal(sfxRes.ok, true);
  assert.ok(sfxRes.domainEvents?.some((e) => e.event === 'sfx:updated' && e.itemId === 'script_42'));

  // 4b. Radar Taste calibration invalidates Brain cache and emits radar:updated
  let cacheInvalidatedFor = '';
  const tasteRes = await executeFourHandsToolCall(
    'radar_taste_calibrate',
    { signal: 'more_like_this', format: 'Cinematic B-Roll', topic: 'espresso' },
    {
      userId: 'user_1',
      profileId: 'prof_1',
      userPromptText: 'Show me more cinematic B-roll in VideoRadar',
      deps: {
        recordRadarFeedback: async () => ({ ok: true }) as any,
        recomputeTasteProfile: async () =>
          ({
            positive_count: 4,
            negative_count: 1,
            taste_summary: { top_formats: ['cinematic_broll'], top_topics: ['espresso'], avoided_formats: [] },
          }) as any,
        invalidateBrainCache: (uid: string) => {
          cacheInvalidatedFor = uid;
        },
      },
    }
  );
  assert.equal(tasteRes.ok, true);
  assert.equal(cacheInvalidatedFor, 'user_1');
  assert.ok(tasteRes.domainEvents?.some((e) => e.event === 'radar:updated'));

  // 4c. Image Notes list & delete confirmation
  const imgDelRes = await executeFourHandsToolCall(
    'image_notes_manage',
    { action: 'delete', noteId: 'note-uuid-1' },
    {
      userId: 'user_1',
      profileId: 'prof_1',
      userPromptText: 'Delete that image note',
    }
  );
  assert.equal(imgDelRes.response.requiresConfirmation, true);
  assert.equal(imgDelRes.pendingConfirmation?.actionType, 'image_note_delete');

  // 4d. Niche Learning guest safety (returns idle without leaking other users' jobs)
  const guestNicheRes = await executeFourHandsToolCall(
    'niche_learning_status',
    {},
    {
      userId: 'guest_999',
      profileId: 'default',
      isAuthenticated: false,
      userPromptText: 'Check my niche learning status',
    }
  );
  assert.equal(guestNicheRes.ok, true);
  assert.equal(guestNicheRes.response.status, 'idle');

  // 4e. Memory & Preferences preserves both durable preference proposals AND custom Agent Skills
  const skillRes = await executeFourHandsToolCall(
    'memory_and_preferences',
    {
      action: 'activate_skill',
      skillName: 'Retention Surgeon',
      skillPrompt: 'Cut every line longer than 12 words.',
    },
    {
      userId: 'user_1',
      profileId: 'prof_1',
      userPromptText: 'Activate Retention Surgeon skill',
    }
  );
  assert.equal(skillRes.ok, true);
  assert.equal(skillRes.clientAction?.type, 'activate_or_train_skill');
  assert.equal(skillRes.clientAction?.skillName, 'Retention Surgeon');
});

test('5. True token streaming & Two-Tier Split-Phase routing (Flash Phase A tools -> Hydrogen Phase B fresh streaming turn)', async () => {
  // 5a. Direct streaming on Flash low emits incremental deltas
  const directDeltas: string[] = [];
  const directRes = await executeRoutedGenerateContentStream({
    task: 'copilot-chat',
    provider: 'vertex_ai',
    singleModelProbe: { model: TIER_2_CREATIVE_MODEL, thinkingLevel: 'low' },
    params: { contents: [{ role: 'user', parts: [{ text: 'Say hi' }] }] },
    onTextDelta: (d) => directDeltas.push(d),
    invokeStreamFn: async function* () {
      yield { candidates: [{ content: { parts: [{ text: 'Hello ' }] } }] };
      yield { candidates: [{ content: { parts: [{ text: 'creator!' }] } }] };
    },
  });
  assert.deepEqual(directDeltas, ['Hello ', 'creator!']);
  assert.equal(directRes.text, 'Hello creator!');
  assert.equal(directRes.modelUsed, TIER_2_CREATIVE_MODEL);

  // 5b. Two-tier split-phase: Phase A executes tool on Flash (0 pre-tool text deltas),
  //     Phase B escalates to Hydrogen as a FRESH turn (no cross-model thoughtSignature parts!)
  const invokedModels: Array<{ phase: string; model: string; hasTools: boolean; hasThoughtSig: boolean }> = [];
  const streamedDeltas: string[] = [];

  const escalationCheck = shouldEscalateToHydrogenSynthesis({
    userPromptText: 'Write a full 60s viral script with shot-by-shot beats from this reel',
    executedTools: ['reel_deep_inspect'],
  });
  assert.equal(escalationCheck.escalate, true);

  let phaseARound = 0;
  const twoTier = await runTwoTierFourHandsAgentTurn({
    task: 'copilot-chat',
    provider: 'vertex_ai',
    contents: [{ role: 'user', parts: [{ text: 'Write a full 60s viral script from this reel' }] }],
    tools: FOUR_HANDS_TOOL_DECLARATIONS,
    userPromptText: 'Write a full 60s viral script from this reel',
    decideHydrogenEscalation: ({ executedTools, deepReasoning }) =>
      shouldEscalateToHydrogenSynthesis({
        userPromptText: 'Write a full 60s viral script from this reel',
        executedTools,
        deepReasoning,
      }),
    executeTool: async (name) => ({
      ok: true,
      label: `Executed ${name}`,
      transcript: 'Hook: stop shooting flat lighting.',
    }),
    onTextDelta: (d) => streamedDeltas.push(d),
    invokeModelFn: async ({ model, requestParams }) => {
      phaseARound += 1;
      invokedModels.push({
        phase: `phaseA_${phaseARound}`,
        model,
        hasTools: Boolean(requestParams.config?.tools),
        hasThoughtSig: JSON.stringify(requestParams.contents || []).includes('thoughtSignature'),
      });
      if (phaseARound === 1) {
        return {
          candidates: [
            {
              content: {
                role: 'model',
                parts: [
                  {
                    thoughtSignature: 'flash_sig_xyz',
                    functionCall: { name: 'reel_deep_inspect', args: { shortcodeOrUrl: 'DAbc123' } },
                  },
                ],
              },
            },
          ],
        };
      }
      return {
        candidates: [{ content: { role: 'model', parts: [{ text: 'Tool gathering done.' }] } }],
      };
    },
    invokeStreamFn: async function* ({ model, requestParams }) {
      invokedModels.push({
        phase: 'phaseB_stream',
        model,
        hasTools: Boolean(requestParams.config?.tools),
        hasThoughtSig: JSON.stringify(requestParams.contents || []).includes('thoughtSignature'),
      });
      yield { candidates: [{ content: { parts: [{ text: '### HOOK\n' }] } }] };
      yield { candidates: [{ content: { parts: [{ text: '> "Stop shooting flat lighting."' }] } }] };
    },
  });

  assert.equal(twoTier.phaseAModel, TIER_2_CREATIVE_MODEL);
  assert.equal(twoTier.synthesisModel, TIER_1_HEAVY_MODEL);
  assert.equal(twoTier.escalatedToHydrogen, true);
  assert.deepEqual(streamedDeltas, ['### HOOK\n', '> "Stop shooting flat lighting."']);

  const phaseBRecord = invokedModels.find((m) => m.phase === 'phaseB_stream');
  assert.ok(phaseBRecord, 'Phase B streaming turn must execute');
  assert.equal(phaseBRecord.model, TIER_1_HEAVY_MODEL);
  assert.equal(phaseBRecord.hasTools, false, 'Phase B final synthesis must run with tools undefined');
  assert.equal(
    phaseBRecord.hasThoughtSig,
    false,
    'Phase B Hydrogen fresh turn must NOT contain Flash thoughtSignature parts'
  );
});

test('6. Live UI Pilot command dispatch, enriched LiveWorkspaceState, and cached Radar Taste DNA in CreatorBrainContext', async () => {
  resetEcosystemBusState();

  updateLiveWorkspaceState({
    activePage: 'videoradar',
    activeProfileId: 'profile_cine',
    radarFilters: {
      scope: 'my_niche',
      minViews: 100000,
      videoFormat: 'cinematic_broll',
      sortOrder: 'views',
    },
    visibleReelShortcodes: ['SC1', 'SC2'],
    activeSfxCategory: 'whooshes',
  });

  const snap = getLiveWorkspaceState();
  assert.equal(snap.activeProfileId, 'profile_cine');
  assert.equal(snap.radarFilters?.minViews, 100000);
  assert.equal(snap.radarFilters?.videoFormat, 'cinematic_broll');
  assert.deepEqual(snap.visibleReelShortcodes, ['SC1', 'SC2']);
  assert.equal(snap.activeSfxCategory, 'whooshes');

  const receivedUiCommands: AgentUiCommand[] = [];
  const unsubUi = subscribeAgentUiCommand((cmd) => receivedUiCommands.push(cmd));

  const pilotRes = await executeFourHandsToolCall(
    'ui_pilot_command',
    {
      command: 'radar_set_filters',
      minViews: 100000,
      videoFormat: 'Cinematic B-Roll',
      autoFetch: true,
    },
    {
      userId: 'user_1',
      profileId: 'profile_cine',
      userPromptText: 'Filter VideoRadar to 100K+ Cinematic B-Roll',
      onUiCommand: (cmd) => dispatchAgentUiCommand(cmd),
    }
  );
  unsubUi();

  assert.equal(pilotRes.ok, true);
  assert.equal(receivedUiCommands.length, 1);
  assert.equal(receivedUiCommands[0].command, 'radar_set_filters');
  if (receivedUiCommands[0].command === 'radar_set_filters') {
    assert.equal(receivedUiCommands[0].minViews, 100000);
    assert.equal(receivedUiCommands[0].videoFormat, 'cinematic_broll');
  }

  // Verify EcosystemBus delivers board:updated and sfx:updated live
  const receivedEvents: string[] = [];
  const unsubBoard = subscribeEcosystemEvent('board:updated', (p) => receivedEvents.push(`board:${p.itemId}`));
  const unsubSfx = subscribeEcosystemEvent('sfx:updated', (p) => receivedEvents.push(`sfx:${p.sfxCueIds?.join(',')}`));
  emitEcosystemEvent('board:updated', { itemId: 'card_9', source: 'agent_tool' });
  emitEcosystemEvent('sfx:updated', { sfxCueIds: ['sfx_1'], source: 'agent_tool' });
  unsubBoard();
  unsubSfx();
  assert.deepEqual(receivedEvents, ['board:card_9', 'sfx:sfx_1']);

  // Verify compact Radar Taste DNA is injected into CreatorBrainContext and compiled prompt block
  invalidateBrainCache('taste_test_user');
  const brainCtx = await buildBrainContext({
    userId: 'taste_test_user',
    profileId: 'prof_taste',
    taskType: 'global_agent',
    creatorDna: { primaryNiche: 'Coffee Filmmaking' },
    loadDbDnaFn: async () => null,
    loadDbWorkspaceFn: async () => null,
    retrieveContextFn: async () => ({ playbook: null, personalWinners: [], nichePatterns: [] }),
    loadRadarTasteFn: async () => ({
      topFormats: ['cinematic_broll', 'voiceover_broll'],
      topTopics: ['espresso lighting', 'pour over'],
      avoidFormats: ['skit_character'],
      positiveCount: 12,
      negativeCount: 3,
    }),
  });
  const compiledPrompt = compileBrainPromptBlock(brainCtx);
  assert.ok(compiledPrompt.includes('RADAR TASTE DNA (12 likes / 3 hides)'));
  assert.ok(compiledPrompt.includes('cinematic_broll'));
  assert.ok(compiledPrompt.includes('Avoided Formats: skit_character'));
});
