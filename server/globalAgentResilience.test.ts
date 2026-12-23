import test from 'node:test';
import assert from 'node:assert/strict';
import { ThinkingLevel } from '@google/genai';
import {
  DEFAULT_GLOBAL_AGENT_AI_TIMEOUT_MS,
  DEFAULT_SCRIPT_GENERATION_AI_TIMEOUT_MS,
  FAST_STRUCTURED_LITE_MODEL,
  GLOBAL_AGENT_FAST_FALLBACK_MODEL,
  GLOBAL_AGENT_MAX_HISTORY_MESSAGES,
  TIER_1_HEAVY_MODEL,
  TIER_2_CREATIVE_MODEL,
  executeRoutedGenerateContent,
  isTransientFailoverError,
  resolveDefaultAiTimeoutMs,
  resolveTaskTierAndCascade,
  runTwoTierFourHandsAgentTurn,
  sanitizeVertexRequest,
  trimGlobalAgentConversationContents,
} from '../src/services/aiRouter.ts';
import {
  MAX_DYNAMIC_PLAYBOOK_CHARS,
  YOUTUMAX_PRODUCT_MAP_PROMPT,
  routeDynamicPlaybookModules,
} from './aiPlaybookRouter.ts';
import {
  COPILOT_PLAYBOOK_RULES,
  enforceCopilotIntentGuards,
} from './briefCopilotPlaybook.ts';
import {
  BRIEF_COPILOT_RATE_LIMIT_WINDOW_MS,
  BriefCopilotRateLimiter,
  buildBriefCopilotPrompt,
  generateBriefCopilotReply,
} from './briefCopilotService.ts';

test('Global Agent timeouts give copilot-chat/board-chat/chat 50s while preserving script-generate 75s & questions 30s', () => {
  assert.equal(DEFAULT_GLOBAL_AGENT_AI_TIMEOUT_MS, 50_000);
  assert.equal(resolveDefaultAiTimeoutMs('creative', 'copilot-chat'), 50_000);
  assert.equal(resolveDefaultAiTimeoutMs('creative', 'board-chat'), 50_000);
  assert.equal(resolveDefaultAiTimeoutMs('creative', 'chat'), 50_000);
  assert.equal(resolveDefaultAiTimeoutMs('creative', 'questions'), 30_000);
  assert.equal(resolveDefaultAiTimeoutMs('creative', 'script-generate'), DEFAULT_SCRIPT_GENERATION_AI_TIMEOUT_MS);
  assert.equal(resolveDefaultAiTimeoutMs('heavy', 'video-analyze'), 60_000);
});

test('Vertex power copilot-chat uses gemini-4-hydrogen with LOW thinking, strips thinkingBudget/MINIMAL, and cascades to Flash Lite', () => {
  const route = resolveTaskTierAndCascade('copilot-chat', {
    provider: 'vertex_ai',
    routingProfile: 'vertex_power',
  });
  assert.equal(route.primaryModel, TIER_1_HEAVY_MODEL);
  assert.equal(route.primaryThinking, 'low');
  assert.equal(route.cascade.length, 2);
  assert.deepEqual(route.cascade[0], { model: TIER_1_HEAVY_MODEL, thinkingLevel: 'low' });
  assert.deepEqual(route.cascade[1], {
    model: FAST_STRUCTURED_LITE_MODEL,
    thinkingLevel: 'low',
  });
  assert.equal(GLOBAL_AGENT_FAST_FALLBACK_MODEL, FAST_STRUCTURED_LITE_MODEL);

  // Explicit deepReasoning escalates to high cleanly
  const deepRoute = resolveTaskTierAndCascade('copilot-chat', {
    provider: 'vertex_ai',
    routingProfile: 'vertex_power',
    deepReasoning: true,
  });
  assert.equal(deepRoute.primaryThinking, 'high');

  // sanitizeVertexRequest NEVER sends MINIMAL and NEVER mixes thinkingBudget with thinkingLevel
  const sanitized = sanitizeVertexRequest(
    TIER_1_HEAVY_MODEL,
    {
      temperature: 0.7,
      thinkingBudget: 1024,
      thinking_budget: 512,
      thinkingConfig: {
        thinkingLevel: 'MINIMAL',
        thinkingBudget: 2048,
      },
    },
    { thinkingLevel: 'minimal' }
  );
  assert.equal(sanitized.model, TIER_1_HEAVY_MODEL);
  assert.equal(sanitized.thinkingLevel, 'low');
  assert.equal(sanitized.sdkThinkingLevel, ThinkingLevel.LOW);
  const tc = sanitized.config.thinkingConfig as Record<string, unknown>;
  assert.equal(tc.thinkingLevel, ThinkingLevel.LOW);
  assert.equal('thinkingBudget' in tc, false);
  assert.equal('thinking_budget' in tc, false);
  assert.equal('thinkingBudget' in sanitized.config, false);
  assert.equal('thinking_budget' in sanitized.config, false);
  assert.equal('temperature' in sanitized.config, false);
});

test('isTransientFailoverError triggers failover on 504/DEADLINE_EXCEEDED/503/AbortError and blocks 400/401/403/404/callerAborted', () => {
  const err504 = Object.assign(new Error('504 DEADLINE_EXCEEDED: upstream timeout'), { status: 504 });
  assert.equal(isTransientFailoverError(err504).shouldFailover, true);
  assert.equal(isTransientFailoverError(err504).reason, 'timeout_504');

  const errGrpcDeadline = new Error('{"error":{"code":504,"message":"Deadline expired","status":"DEADLINE_EXCEEDED"}}');
  assert.equal(isTransientFailoverError(errGrpcDeadline).shouldFailover, true);
  assert.equal(isTransientFailoverError(errGrpcDeadline).reason, 'timeout_504');

  const err503 = Object.assign(new Error('503 UNAVAILABLE: model overloaded'), { status: 503 });
  assert.equal(isTransientFailoverError(err503).shouldFailover, true);
  assert.equal(isTransientFailoverError(err503).reason, 'transient_503');

  const errAbort = new DOMException('This operation was aborted', 'AbortError');
  assert.equal(isTransientFailoverError(errAbort).shouldFailover, true);
  assert.equal(isTransientFailoverError(errAbort).reason, 'abort_timeout');

  // Caller-initiated abort must NOT failover
  assert.equal(isTransientFailoverError(errAbort, { callerAborted: true }).shouldFailover, false);

  // 400/401/403/404 must NEVER be swallowed by failover
  for (const [status, msg] of [
    [400, '400 INVALID_ARGUMENT: thinkingBudget not supported'],
    [401, '401 UNAUTHENTICATED: bad credentials'],
    [403, '403 PERMISSION_DENIED: missing IAM role'],
    [404, '404 NOT_FOUND: model not found'],
  ] as const) {
    const err = Object.assign(new Error(msg), { status });
    const res = isTransientFailoverError(err);
    assert.equal(res.shouldFailover, false, `HTTP ${status} must not trigger failover`);
    assert.equal(res.statusCode, status);
  }
});

test('executeRoutedGenerateContent fails over ONCE to gemini-3.1-flash-lite on 504/503/AbortError and rethrows 400 immediately', async () => {
  for (const simErr of [
    Object.assign(new Error('504 DEADLINE_EXCEEDED'), { status: 504 }),
    Object.assign(new Error('503 UNAVAILABLE'), { status: 503 }),
    new DOMException('This operation was aborted', 'AbortError'),
  ]) {
    const triedModels: string[] = [];
    const res = await executeRoutedGenerateContent({
      task: 'copilot-chat',
      provider: 'vertex_ai',
      routingProfile: 'vertex_power',
      backoffDelayMs: 0,
      params: { contents: [{ role: 'user', parts: [{ text: 'How does Tracked Channels work?' }] }] },
      invokeModelFn: async ({ model, thinkingLevel }) => {
        triedModels.push(`${model}:${thinkingLevel}`);
        if (model === TIER_1_HEAVY_MODEL) {
          throw simErr;
        }
        return { text: 'Tracked Channels auto-sync in the background every 24h.' };
      },
    });
    assert.equal(res.modelUsed, FAST_STRUCTURED_LITE_MODEL);
    assert.equal(res.thinkingLevelUsed, 'low');
    assert.equal(triedModels[0], `${TIER_1_HEAVY_MODEL}:low`);
    assert.equal(triedModels[triedModels.length - 1], `${FAST_STRUCTURED_LITE_MODEL}:low`);
  }

  // 400 INVALID_ARGUMENT must NOT failover
  let badReqAttempts = 0;
  await assert.rejects(
    async () => {
      await executeRoutedGenerateContent({
        task: 'copilot-chat',
        provider: 'vertex_ai',
        routingProfile: 'vertex_power',
        backoffDelayMs: 0,
        params: { contents: [{ role: 'user', parts: [{ text: 'Bad schema test' }] }] },
        invokeModelFn: async () => {
          badReqAttempts += 1;
          throw Object.assign(new Error('400 INVALID_ARGUMENT: bad schema'), { status: 400 });
        },
      });
    },
    (err: any) => err?.status === 400
  );
  assert.equal(badReqAttempts, 1);
});

test('runTwoTierFourHandsAgentTurn fails over ONCE on Phase B Hydrogen 504/503, rethrows 400, and trims history to <= 12 prior turns', async () => {
  // 1. History trimming
  const longHistory = Array.from({ length: 26 }, (_, i) => ({
    role: i % 2 === 0 ? 'user' : 'model',
    parts: [{ text: `Turn ${i + 1}` }],
  }));
  longHistory.push({ role: 'user', parts: [{ text: 'Final active question' }] });
  const trimmed = trimGlobalAgentConversationContents(longHistory, GLOBAL_AGENT_MAX_HISTORY_MESSAGES);
  assert.ok(trimmed.length <= GLOBAL_AGENT_MAX_HISTORY_MESSAGES + 1);
  assert.equal(trimmed[0].role, 'user', 'Trimmed history must never start on an orphan model turn');
  assert.equal(trimmed[trimmed.length - 1].parts[0].text, 'Final active question');
  assert.equal(longHistory.length, 27, 'trimGlobalAgentConversationContents must not mutate input');

  // 2. Phase B Hydrogen 504 -> single fast Flash failover with identical prompt
  const phaseBCalls: Array<{ model: string; thinkingLevel: string; promptCount: number }> = [];
  const turnRes = await runTwoTierFourHandsAgentTurn({
    task: 'copilot-chat',
    provider: 'vertex_ai',
    routingProfile: 'vertex_power',
    contents: longHistory,
    tools: [],
    userPromptText: 'Write a full 60s script',
    decideHydrogenEscalation: () => ({
      escalate: true,
      thinkingLevel: 'medium',
      reason: 'heavy_creative_synthesis',
    }),
    executeTool: async () => ({ ok: true, label: 'noop' }),
    invokeStreamFn: async ({ model, thinkingLevel, requestParams }) => {
      phaseBCalls.push({
        model,
        thinkingLevel,
        promptCount: Array.isArray(requestParams.contents) ? requestParams.contents.length : 0,
      });
      if (model === TIER_1_HEAVY_MODEL) {
        throw Object.assign(new Error('504 DEADLINE_EXCEEDED'), { status: 504 });
      }
      return (async function* () {
        yield { candidates: [{ content: { parts: [{ text: 'Fallback script ready.' }] } }] };
      })();
    },
  });

  assert.equal(turnRes.replyText, 'Fallback script ready.');
  assert.equal(turnRes.usedFastFallback, true);
  assert.equal(turnRes.fallbackReason, 'timeout_504');
  assert.equal(turnRes.synthesisModel, FAST_STRUCTURED_LITE_MODEL);
  assert.equal(turnRes.synthesisThinkingLevel, 'low');
  assert.equal(phaseBCalls.length, 2);
  assert.equal(phaseBCalls[0].model, TIER_1_HEAVY_MODEL);
  assert.equal(phaseBCalls[1].model, FAST_STRUCTURED_LITE_MODEL);
  assert.ok(phaseBCalls[0].promptCount <= GLOBAL_AGENT_MAX_HISTORY_MESSAGES + 1);

  // 3. Phase A 400 INVALID_ARGUMENT must NOT failover
  let phaseA400Calls = 0;
  await assert.rejects(
    async () => {
      await runTwoTierFourHandsAgentTurn({
        task: 'copilot-chat',
        provider: 'vertex_ai',
        routingProfile: 'vertex_power',
        contents: [{ role: 'user', parts: [{ text: 'Hi' }] }],
        tools: [{ name: 'dummy_tool', description: 'test' }],
        userPromptText: 'Hi',
        executeTool: async () => ({ ok: true, label: 'ok' }),
        invokeStreamFn: async () => {
          phaseA400Calls += 1;
          throw Object.assign(new Error('400 INVALID_ARGUMENT: invalid function declaration'), {
            status: 400,
          });
        },
      });
    },
    (err: any) => err?.status === 400
  );
  assert.equal(phaseA400Calls, 1);
  assert.equal(TIER_2_CREATIVE_MODEL, 'gemini-3.8-flash');
});

test('Zero-Assumption Gear/Location Grounding Rule & Pre-Generation Modal Handoff Copy stay under prompt caps', async () => {
  // 1. Layer 1 Product Map includes zero-assumption grounding and stays <= 2,400 chars
  assert.ok(
    YOUTUMAX_PRODUCT_MAP_PROMPT.length <= 2_400,
    `Layer 1 must stay <= 2400 chars (got ${YOUTUMAX_PRODUCT_MAP_PROMPT.length})`
  );
  assert.ok(YOUTUMAX_PRODUCT_MAP_PROMPT.includes('GROUNDING:'));
  assert.ok(YOUTUMAX_PRODUCT_MAP_PROMPT.includes('NEVER invent specific camera bodies'));
  assert.ok(YOUTUMAX_PRODUCT_MAP_PROMPT.includes('your camera/phone'));

  // 2. Dynamic router stays <= 4,500 chars
  const routed = routeDynamicPlaybookModules({
    agent: 'adapt_copilot',
    message: 'Give me 3 raw travel filmmaking ideas with natural lighting and zero fluff',
    hasActiveBrief: true,
    modalMode: 'build_shot_list',
  });
  assert.ok(routed.charCount <= MAX_DYNAMIC_PLAYBOOK_CHARS);

  // 3. Playbook preserves exactly 30 rules and includes zero-assumption gear ban + modal handoff
  assert.equal(COPILOT_PLAYBOOK_RULES.length, 30);
  const rule20 = COPILOT_PLAYBOOK_RULES.find((r) => r.id === 20);
  assert.ok(rule20?.directive.includes('NEVER name specific camera bodies'));
  const rule5 = COPILOT_PLAYBOOK_RULES.find((r) => r.id === 5);
  assert.ok(rule5?.directive.includes('Build Shot List (5 cr)'));
  assert.ok(rule5?.directive.includes('Adapt Script (5 cr)'));

  // 4. Co-Pilot system instruction & user prompt carry grounding + exact pre-gen CTA button
  let capturedSystem = '';
  const limiter = new BriefCopilotRateLimiter(20, BRIEF_COPILOT_RATE_LIMIT_WINDOW_MS);
  await generateBriefCopilotReply(
    'resilience-user-1',
    {
      userMessage: 'Okay got it, thanks!',
      mode: 'express',
      modalMode: 'build_shot_list',
      audioStyle: 'short_vo',
      creatorDna: { primaryNiche: 'Travel Filmmaking' },
      currentBrief: { expressTopic: 'Rainy street pacing' },
    },
    {
      rateLimiter: limiter,
      loadBrainContextFn: async () => null,
      modelCaller: async (_prompt, sys) => {
        capturedSystem = sys;
        return JSON.stringify({
          intentMode: 'clarification_or_qa',
          reply: "You're set — click Build Shot List (5 cr) whenever you're ready.",
          ideaOptions: [],
          suggestedPatch: null,
          followUpChips: ['Refine shots'],
        });
      },
    }
  );
  assert.ok(capturedSystem.includes('ZERO-ASSUMPTION GEAR, LOCATION & METRIC GROUNDING'));
  assert.ok(capturedSystem.includes('EXACT PRE-GENERATION MODAL HANDOFF COPY'));
  assert.ok(capturedSystem.includes('Build Shot List (5 cr)'));
  assert.ok(capturedSystem.includes('Adapt Script (5 cr)'));

  const shotListPrompt = buildBriefCopilotPrompt({
    userMessage: 'Ready',
    history: [],
    mode: 'express',
    modalMode: 'build_shot_list',
    audioStyle: 'short_vo',
    profileId: 'default',
    sourceReel: null,
    creatorDna: null,
    currentBrief: {},
  });
  assert.ok(shotListPrompt.includes('PRE-GENERATION ACTION BUTTON: Build Shot List (5 cr)'));

  const adaptScriptPrompt = buildBriefCopilotPrompt({
    userMessage: 'Ready',
    history: [],
    mode: 'express',
    modalMode: 'adapt_script',
    profileId: 'default',
    sourceReel: null,
    creatorDna: null,
    currentBrief: {},
  });
  assert.ok(adaptScriptPrompt.includes('PRE-GENERATION ACTION BUTTON: Adapt Script (5 cr)'));

  // 5. Deterministic Guard 7d rewrites premature Teleprompter drift in Build Shot List modal
  const fixedShotListAck = enforceCopilotIntentGuards(
    {
      intentMode: 'clarification_or_qa',
      reply: "When you're ready to start, open the Teleprompter or start your Shot List.",
      ideaOptions: [],
      suggestedPatch: null,
      followUpChips: ['Tweak audio'],
    },
    'Okay got it, thanks',
    { expressTopic: 'Cinematic rainy night walk' },
    { modalMode: 'build_shot_list', audioStyle: 'short_vo' }
  );
  assert.equal(fixedShotListAck.ideaOptions.length, 0);
  assert.equal(fixedShotListAck.suggestedPatch, null);
  assert.equal(/teleprompter/i.test(fixedShotListAck.reply), false);
  assert.ok(fixedShotListAck.reply.includes('Build Shot List (5 cr)'));

  // Genuine user question about Teleprompter is NOT rewritten
  const genuineTeleprompterQa = enforceCopilotIntentGuards(
    {
      intentMode: 'clarification_or_qa',
      reply: 'Once generated, open the Teleprompter tab inside Projects to read line by line.',
      ideaOptions: [],
      suggestedPatch: null,
      followUpChips: ['Next step'],
    },
    'How does the Teleprompter work?',
    {},
    { modalMode: 'build_shot_list' }
  );
  assert.ok(genuineTeleprompterQa.reply.includes('Teleprompter'));
});
