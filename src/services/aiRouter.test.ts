import test from 'node:test';
import assert from 'node:assert/strict';
import { ThinkingLevel } from '@google/genai';
import {
  AllModelsExhaustedError,
  DEFAULT_MODEL_COOLDOWN_MS,
  DEFAULT_SCRIPT_GENERATION_AI_TIMEOUT_MS,
  DEFAULT_VERTEX_LOCATION,
  MAX_VERTEX_INLINE_MEDIA_BYTES,
  ModelCooldownTracker,
  TIER_1_HEAVY_MODEL,
  TIER_2_CREATIVE_MODEL,
  TIER_3_UTILITY_MODEL,
  USER_FRIENDLY_EXHAUSTED_MESSAGE,
  buildDirectorQualityGatePrefix,
  buildGenAIClientConfig,
  buildPrefixCachedSystemInstruction,
  buildSanitizedModelConfig,
  clearAiRouterSessionTelemetryForTests,
  clearServerAiProviderForTests,
  executeRoutedGenerateContent,
  formatAdminDiagnosticError,
  getActiveServerAiProvider,
  getAiProviderDefaultFromEnv,
  getAiRouterSessionTelemetry,
  inspectAiProviderReadiness,
  isRateLimitOrTransientOverloadError,
  parseVertexCredentialsJson,
  recordAiRouterCacheHit,
  resolveActiveAiRoutingProfile,
  resolveDefaultAiTimeoutMs,
  resolveEffectiveProviderAndKey,
  resolveMaxOutputTokensForTask,
  resolveTaskTierAndCascade,
  runVertexAiDiagnostics,
  safeStructuredCall,
  sanitizeAiErrorMessageForUi,
  sanitizeVertexRequest,
  setServerAiProvider,
  setServerVertexPowerMode,
  shouldAttachDirectorQualityGate,
  stripMarkdownCodeFences,
  testActiveAiProvider,
  toSdkThinkingLevel,
  validateUserGeminiApiKey,
  validateVertexInlineMediaBytes,
} from './aiRouter.ts';
import { isVerifiedAdminUser, parseAdminEmailAllowlist } from './aiProviderConfig.ts';
import {
  buildAiCacheHash,
  clearMemoryAiCacheForTests,
  runWithPersistentAiCache,
} from '../db/aiCacheRepo.ts';

test('Tier 1 (heavy) tasks route to gemini-4-hydrogen with low thinking by default and cascade to 3.8-flash then 3.5-flash-lite', () => {
  const heavyTasks = [
    'video-analyze',
    'voice-dna-analyze',
    'director-audit',
    'board-synthesis',
  ] as const;

  for (const task of heavyTasks) {
    const route = resolveTaskTierAndCascade(task, { deepReasoning: false });
    assert.equal(route.tier, 'heavy');
    assert.equal(route.primaryModel, TIER_1_HEAVY_MODEL);
    assert.equal(route.primaryThinking, 'low');
    assert.deepEqual(route.cascade, [
      { model: 'gemini-4-hydrogen', thinkingLevel: 'low' },
      { model: 'gemini-3.8-flash', thinkingLevel: 'medium' },
      { model: 'gemini-3.5-flash-lite', thinkingLevel: 'low' },
    ]);
  }

  // Only escalates when Deep Reasoning is explicitly enabled
  const escalated = resolveTaskTierAndCascade('director-audit', {
    deepReasoning: true,
  });
  assert.equal(escalated.primaryModel, TIER_1_HEAVY_MODEL);
  assert.equal(escalated.primaryThinking, 'medium');
});

test('Tier 2 (creative) tasks route to gemini-3.8-flash (medium for writing, low for light ideation) and cascade to hydrogen(low) then flash-lite(low)', () => {
  const writingTasks = [
    'copilot-chat',
    'script-generate',
    'ig-stories',
    'carousel',
    'questions',
    'flop-rescue',
  ] as const;

  for (const task of writingTasks) {
    const route = resolveTaskTierAndCascade(task);
    assert.equal(route.tier, 'creative');
    assert.equal(route.primaryModel, TIER_2_CREATIVE_MODEL);
    assert.equal(route.primaryThinking, 'medium');
    assert.deepEqual(route.cascade, [
      { model: 'gemini-3.8-flash', thinkingLevel: 'medium' },
      { model: 'gemini-4-hydrogen', thinkingLevel: 'low' },
      { model: 'gemini-3.5-flash-lite', thinkingLevel: 'low' },
    ]);
  }

  const lightIdeationTasks = ['sparks', 'hook-battle', 'daily-pulse'] as const;
  for (const task of lightIdeationTasks) {
    const route = resolveTaskTierAndCascade(task);
    assert.equal(route.tier, 'creative');
    assert.equal(route.primaryModel, TIER_2_CREATIVE_MODEL);
    assert.equal(route.primaryThinking, 'low');
    assert.deepEqual(route.cascade, [
      { model: 'gemini-3.8-flash', thinkingLevel: 'low' },
      { model: 'gemini-4-hydrogen', thinkingLevel: 'low' },
      { model: 'gemini-3.5-flash-lite', thinkingLevel: 'low' },
    ]);
  }
});

test('Tier 3 (utility) tasks route strictly to gemini-3.5-flash-lite with minimal thinking and cascade to 3.8-flash(low)', () => {
  const utilityTasks = [
    'json-cleanup',
    'shot-list-parse',
    'title-tag-extract',
    'query-extract',
    'byok-validate',
  ] as const;

  for (const task of utilityTasks) {
    const route = resolveTaskTierAndCascade(task);
    assert.equal(route.tier, 'utility');
    assert.equal(route.primaryModel, TIER_3_UTILITY_MODEL);
    assert.equal(route.primaryThinking, 'minimal');
    assert.deepEqual(route.cascade, [
      { model: 'gemini-3.5-flash-lite', thinkingLevel: 'minimal' },
      { model: 'gemini-3.8-flash', thinkingLevel: 'low' },
    ]);
  }
});

test('buildSanitizedModelConfig enforces thinkingConfig, strips sampling params on gemini-4-hydrogen, and sets MEDIA_RESOLUTION_LOW on video requests', () => {
  const hydrogenCfg = buildSanitizedModelConfig({
    model: TIER_1_HEAVY_MODEL,
    thinkingLevel: 'low',
    task: 'video-analyze',
    rawConfig: {
      temperature: 0.7,
      topP: 0.95,
      topK: 40,
      thinking_budget: 2048,
      thinkingConfig: { thinkingBudget: 1024 },
      systemInstruction: 'Dynamic task rules.',
    },
    prefixBlocks: {
      staticSystemPrefix: 'STATIC SYSTEM CONSTITUTION',
      creatorProfilePrefix: 'CREATOR PROFILE: @alex',
      voiceDnaPrefix: 'VOICE DNA: Direct punchy cadence',
    },
  });

  // Never passes temperature, topP, topK to gemini-4-hydrogen
  assert.equal('temperature' in hydrogenCfg, false);
  assert.equal('topP' in hydrogenCfg, false);
  assert.equal('topK' in hydrogenCfg, false);
  assert.equal('thinking_budget' in hydrogenCfg, false);
  assert.deepEqual(hydrogenCfg.thinkingConfig, {
    thinkingLevel: ThinkingLevel.LOW,
  });
  assert.equal(hydrogenCfg.mediaResolution, 'MEDIA_RESOLUTION_LOW');

  // Prefix-cache ordering: static system instruction -> creator profile -> Voice DNA -> dynamic task rules
  const sys = String(hydrogenCfg.systemInstruction);
  assert.ok(sys.startsWith('STATIC SYSTEM CONSTITUTION\n\nCREATOR PROFILE: @alex\n\nVOICE DNA: Direct punchy cadence\n\nDynamic task rules.'));

  // High detail checkbox upgrades mediaResolution to MEDIA_RESOLUTION_HIGH
  const highDetailCfg = buildSanitizedModelConfig({
    model: TIER_1_HEAVY_MODEL,
    thinkingLevel: 'low',
    task: 'video-analyze',
    highDetailVideo: true,
  });
  assert.equal(highDetailCfg.mediaResolution, 'MEDIA_RESOLUTION_HIGH');
});

test('Automatic 429 fallback cascade + 50s per-model cooldown circuit breaker isolated between shared and BYOK keys', async () => {
  const tracker = new ModelCooldownTracker(DEFAULT_MODEL_COOLDOWN_MS);
  let now = 1_700_000_000_000;
  const callLog: Array<{ model: string; thinking: string; apiKey: string }> = [];

  // Call 1: Tier 2 creative task ('script-generate'). Simulate 429 on gemini-3.8-flash so it cascades to gemini-4-hydrogen (low)
  const res1 = await executeRoutedGenerateContent({
    task: 'script-generate',
    params: { contents: 'Write a 45s script' },
    byokApiKey: 'user-byok-key-1234567890',
    cooldownTracker: tracker,
    backoffDelayMs: 0,
    nowFn: () => now,
    invokeModelFn: async ({ apiKey, model, thinkingLevel }) => {
      callLog.push({ model, thinking: thinkingLevel, apiKey });
      if (model === TIER_2_CREATIVE_MODEL) {
        const err: any = new Error('429 RESOURCE_EXHAUSTED');
        err.status = 429;
        throw err;
      }
      return { text: 'Script output from fallback' };
    },
  });

  assert.equal(res1.modelUsed, TIER_1_HEAVY_MODEL);
  assert.equal(res1.thinkingLevelUsed, 'low');
  assert.deepEqual(res1.attemptedModels, ['gemini-3.8-flash', 'gemini-4-hydrogen']);
  assert.equal(callLog.length, 2);

  // Call 2 (10 seconds later with SAME BYOK key): gemini-3.8-flash is in 50s cooldown, so router skips it immediately!
  now += 10_000;
  callLog.length = 0;
  const res2 = await executeRoutedGenerateContent({
    task: 'script-generate',
    params: { contents: 'Write another 45s script' },
    byokApiKey: 'user-byok-key-1234567890',
    cooldownTracker: tracker,
    backoffDelayMs: 0,
    nowFn: () => now,
    invokeModelFn: async ({ apiKey, model, thinkingLevel }) => {
      callLog.push({ model, thinking: thinkingLevel, apiKey });
      return { text: 'Immediate skip of cooled-down model' };
    },
  });

  assert.equal(res2.modelUsed, TIER_1_HEAVY_MODEL);
  assert.deepEqual(res2.attemptedModels, ['gemini-4-hydrogen']);
  assert.equal(callLog.length, 1);

  // Call 3 (at same timestamp but with a DIFFERENT BYOK key): cooldown is isolated per key scope, so gemini-3.8-flash IS used!
  callLog.length = 0;
  const res3 = await executeRoutedGenerateContent({
    task: 'script-generate',
    params: { contents: 'Write with key B' },
    byokApiKey: 'different-byok-key-99999999',
    cooldownTracker: tracker,
    backoffDelayMs: 0,
    nowFn: () => now,
    invokeModelFn: async ({ apiKey, model, thinkingLevel }) => {
      callLog.push({ model, thinking: thinkingLevel, apiKey });
      return { text: 'Success on primary gemini-3.8-flash' };
    },
  });

  assert.equal(res3.modelUsed, TIER_2_CREATIVE_MODEL);
  assert.deepEqual(res3.attemptedModels, ['gemini-3.8-flash']);

  // Call 4 (after 55 seconds pass): first key's cooldown expires and gemini-3.8-flash is healthy again
  now += 55_000;
  const res4 = await executeRoutedGenerateContent({
    task: 'script-generate',
    params: { contents: 'After cooldown reset' },
    byokApiKey: 'user-byok-key-1234567890',
    cooldownTracker: tracker,
    backoffDelayMs: 0,
    nowFn: () => now,
    invokeModelFn: async () => ({ text: 'Primary restored' }),
  });
  assert.equal(res4.modelUsed, TIER_2_CREATIVE_MODEL);
});

test('When every model in the cascade returns 429, throws clean AllModelsExhaustedError without developer model names', async () => {
  const tracker = new ModelCooldownTracker(DEFAULT_MODEL_COOLDOWN_MS);

  await assert.rejects(
    async () => {
      await executeRoutedGenerateContent({
        task: 'video-analyze',
        params: { contents: 'Analyze video' },
        byokApiKey: 'exhausted-byok-key-12345',
        cooldownTracker: tracker,
        backoffDelayMs: 0,
        invokeModelFn: async () => {
          const err: any = new Error('Gemini 4 Hydrogen RESOURCE_EXHAUSTED 429');
          err.status = 429;
          throw err;
        },
      });
    },
    (err: unknown) => {
      assert.ok(err instanceof AllModelsExhaustedError);
      assert.equal(err.message, USER_FRIENDLY_EXHAUSTED_MESSAGE);
      assert.equal(err.message.includes('Hydrogen'), false);
      assert.equal(err.message.includes('LOW'), false);
      assert.deepEqual(err.attemptedModels, [
        'gemini-4-hydrogen',
        'gemini-3.8-flash',
        'gemini-3.5-flash-lite',
      ]);
      return true;
    }
  );

  assert.equal(
    sanitizeAiErrorMessageForUi(new Error('Gemini 4 Hydrogen free-tier rate limit — switch Reasoning to LOW')),
    USER_FRIENDLY_EXHAUSTED_MESSAGE
  );
});

test('Persistent AI cache computes deterministic SHA-256 keys, serves 0-call hits, deduplicates in-flight calls, and honors forceRefresh', async () => {
  clearMemoryAiCacheForTests();

  const k1 = buildAiCacheHash({
    taskType: 'video-analyze',
    normalizedInput: { hash: 'abc123', mode: 'deep', highDetail: false },
    promptVersion: 'v2',
    voiceDnaVersion: 'vdna:on:1',
  });
  const k2 = buildAiCacheHash({
    taskType: 'video-analyze',
    normalizedInput: { mode: 'deep', hash: 'abc123', highDetail: false },
    promptVersion: 'v2',
    voiceDnaVersion: 'vdna:on:1',
  });
  assert.equal(k1, k2);
  assert.equal(k1.length, 64);

  let aiCallCount = 0;
  const runSeed = `test-run-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const runTask = (forceRefresh = false) =>
    runWithPersistentAiCache({
      taskType: 'sparks',
      normalizedInput: { niche: 'filmmaking', objective: 'leads', runSeed },
      promptVersion: 'v1',
      voiceDnaVersion: 'vdna:off',
      forceRefresh,
      execute: async () => {
        aiCallCount += 1;
        return { data: { sparks: ['Spark 1', 'Spark 2'], run: aiCallCount }, modelUsed: TIER_2_CREATIVE_MODEL };
      },
    });

  // First run executes AI call
  const first = await runTask(false);
  assert.equal(first.cached, false);
  assert.equal(aiCallCount, 1);

  // Second run returns cached payload with zero new AI calls
  const second = await runTask(false);
  assert.equal(second.cached, true);
  assert.equal(aiCallCount, 1);
  assert.deepEqual(second.data, first.data);

  // Third run with forceRefresh=true ("Re-run fresh") bypasses cache and updates stored value
  const refreshed = await runTask(true);
  assert.equal(refreshed.cached, false);
  assert.equal(aiCallCount, 2);
  assert.equal(refreshed.data.run, 2);
});

test('validateUserGeminiApiKey validates format and runs 1-token test on gemini-3.5-flash-lite', async () => {
  const shortRes = await validateUserGeminiApiKey('short');
  assert.equal(shortRes.valid, false);

  const okRes = await validateUserGeminiApiKey('AIzaSyValidFreeTierKey123456789', async (key) => {
    assert.equal(key, 'AIzaSyValidFreeTierKey123456789');
    return { text: 'OK' };
  });
  assert.equal(okRes.valid, true);
  assert.equal(okRes.modelTested, TIER_3_UTILITY_MODEL);
});

test('resolveMaxOutputTokensForTask enforces tight task-level output token caps', () => {
  assert.ok(resolveMaxOutputTokensForTask('byok-validate') <= 32);
  assert.ok(resolveMaxOutputTokensForTask('chat-summarize') <= 520);
  assert.ok(resolveMaxOutputTokensForTask('sparks') <= 1800);
  assert.ok(resolveMaxOutputTokensForTask('script-generate') >= 8192);
  assert.ok(resolveMaxOutputTokensForTask('video-analyze') <= 6144);

  const chatCfg = buildSanitizedModelConfig({
    model: TIER_2_CREATIVE_MODEL,
    thinkingLevel: 'low',
    task: 'chat-summarize',
    rawConfig: { maxOutputTokens: 99999 },
  });
  assert.equal(chatCfg.maxOutputTokens, 520);
});

test('Session telemetry records cached prefix tokens, prompt/output/thinking tokens, and DB cache hits per keyScope', async () => {
  clearAiRouterSessionTelemetryForTests();
  const byokKey = 'AIzaSyTelemetryIsolatedKey123456';

  await executeRoutedGenerateContent({
    task: 'copilot-chat',
    params: { contents: 'Write a punchy hook' },
    byokApiKey: byokKey,
    backoffDelayMs: 0,
    invokeModelFn: async () => ({
      text: 'Hook response',
      usageMetadata: {
        promptTokenCount: 1200,
        cachedContentTokenCount: 950,
        candidatesTokenCount: 180,
        thoughtsTokenCount: 64,
      },
    }),
  });

  recordAiRouterCacheHit({
    byokApiKey: byokKey,
    task: 'sparks',
    modelUsed: TIER_2_CREATIVE_MODEL,
  });

  const byokTelemetry = getAiRouterSessionTelemetry(byokKey);
  assert.equal(byokTelemetry.keyScope, 'byok');
  assert.equal(byokTelemetry.calls, 1);
  assert.equal(byokTelemetry.cacheHits, 1);
  assert.equal(byokTelemetry.totalPromptTokens, 1200);
  assert.equal(byokTelemetry.totalCachedContentTokens, 950);
  assert.equal(byokTelemetry.totalOutputTokens, 180);
  assert.equal(byokTelemetry.totalThoughtsTokens, 64);
  assert.equal(byokTelemetry.lastModelUsed, TIER_2_CREATIVE_MODEL);
  assert.equal(byokTelemetry.lastTier, 'cache');
  assert.equal(typeof byokTelemetry.updatedAt, 'number');

  // Shared keyScope remains isolated at zero
  const sharedTelemetry = getAiRouterSessionTelemetry(null);
  assert.equal(sharedTelemetry.keyScope, 'shared');
  assert.equal(sharedTelemetry.calls, 0);
  assert.equal(sharedTelemetry.cacheHits, 0);
});

test('getGenAIClient / buildGenAIClientConfig initializes AI Studio and Vertex AI cleanly and enforces BYOK precedence', () => {
  clearServerAiProviderForTests();

  const studioCfg = buildGenAIClientConfig({
    provider: 'ai_studio',
    env: { GEMINI_API_KEY: 'AIzaSyStudioKey1234567890' },
  });
  assert.equal(studioCfg.provider, 'ai_studio');
  assert.equal(studioCfg.sdkOptions.vertexai, false);
  assert.equal(studioCfg.sdkOptions.apiKey, 'AIzaSyStudioKey1234567890');
  assert.equal(studioCfg.sdkOptions.project, undefined);

  const vertexSaJson = JSON.stringify({
    client_email: 'vertex-runner@demo-proj.iam.gserviceaccount.com',
    private_key: '-----BEGIN PRIVATE KEY-----\nTEST\n-----END PRIVATE KEY-----\n',
    private_key_id: 'key-123',
  });
  const vertexCfg = buildGenAIClientConfig({
    provider: 'vertex_ai',
    env: {
      GOOGLE_CLOUD_PROJECT: 'youtumax-prod',
      GOOGLE_VERTEX_CREDENTIALS_JSON: vertexSaJson,
    },
  });
  assert.equal(vertexCfg.provider, 'vertex_ai');
  assert.equal(vertexCfg.sdkOptions.vertexai, true);
  assert.equal(vertexCfg.sdkOptions.project, 'youtumax-prod');
  assert.equal(vertexCfg.sdkOptions.location, DEFAULT_VERTEX_LOCATION);
  assert.equal(
    (vertexCfg.sdkOptions.googleAuthOptions?.credentials as any)?.client_email,
    'vertex-runner@demo-proj.iam.gserviceaccount.com'
  );

  // ADC mode (Cloud Run) works when GOOGLE_VERTEX_CREDENTIALS_JSON is omitted
  const adcCfg = buildGenAIClientConfig({
    provider: 'vertex_ai',
    env: {
      GOOGLE_CLOUD_PROJECT: 'youtumax-cloudrun',
      GOOGLE_CLOUD_LOCATION: 'us-central1',
    },
  });
  assert.equal(adcCfg.provider, 'vertex_ai');
  assert.equal(adcCfg.sdkOptions.vertexai, true);
  assert.equal(adcCfg.sdkOptions.project, 'youtumax-cloudrun');
  assert.equal(adcCfg.sdkOptions.location, 'us-central1');
  assert.equal(adcCfg.sdkOptions.googleAuthOptions, undefined);

  // BYOK precedence: personal BYOK key forces AI Studio even if server provider is set to vertex_ai
  setServerAiProvider('vertex_ai');
  assert.equal(getActiveServerAiProvider(), 'vertex_ai');
  const resolvedByok = resolveEffectiveProviderAndKey({
    byokApiKey: 'AIzaSyUserPersonalByok999999',
  });
  assert.equal(resolvedByok.provider, 'ai_studio');
  assert.equal(resolvedByok.usedByok, true);

  const byokBuilt = buildGenAIClientConfig({
    provider: 'vertex_ai',
    apiKey: 'AIzaSyUserPersonalByok999999',
    env: {
      GOOGLE_CLOUD_PROJECT: 'youtumax-prod',
    },
  });
  assert.equal(byokBuilt.provider, 'ai_studio');
  assert.equal(byokBuilt.sdkOptions.vertexai, false);
  assert.equal(byokBuilt.sdkOptions.apiKey, 'AIzaSyUserPersonalByok999999');

  clearServerAiProviderForTests();
});

test('inspectAiProviderReadiness detects missing GCP env vars and never exposes secret values', () => {
  const missingBoth = inspectAiProviderReadiness({});
  assert.equal(missingBoth.aiStudio.ready, false);
  assert.deepEqual(missingBoth.aiStudio.missingEnvVars, ['GEMINI_API_KEY']);
  assert.equal(missingBoth.vertexAi.ready, false);
  assert.equal(missingBoth.vertexAi.location, 'global');
  assert.ok(missingBoth.vertexAi.missingEnvVars.some((v) => v.includes('GOOGLE_CLOUD_PROJECT')));
  assert.ok(
    missingBoth.vertexAi.missingEnvVars.includes('GOOGLE_VERTEX_CREDENTIALS_JSON or Cloud Run ADC')
  );

  const cloudRunReady = inspectAiProviderReadiness({
    GEMINI_API_KEY: 'AIzaSySecretKeyDoNotLeak',
    GOOGLE_CLOUD_PROJECT: 'youtumax-gcp',
    K_SERVICE: 'revencofilms',
  });
  assert.equal(cloudRunReady.aiStudio.ready, true);
  assert.equal(cloudRunReady.vertexAi.ready, true);
  assert.equal(cloudRunReady.vertexAi.authSource, 'adc');
  assert.equal(JSON.stringify(cloudRunReady).includes('AIzaSySecretKeyDoNotLeak'), false);
});

test('Per-provider cooldowns are strictly isolated between ai_studio and vertex_ai', async () => {
  clearServerAiProviderForTests();
  const tracker = new ModelCooldownTracker(DEFAULT_MODEL_COOLDOWN_MS);
  const now = 1_700_000_000_000;
  const attempts: Array<{ provider: string; model: string }> = [];

  // Trigger 429 on gemini-3.8-flash under ai_studio
  process.env.GEMINI_API_KEY = process.env.GEMINI_API_KEY || 'AIzaSySharedStudioTestKey12345';
  const studioRes = await executeRoutedGenerateContent({
    task: 'script-generate',
    provider: 'ai_studio',
    params: { contents: 'Studio hook' },
    cooldownTracker: tracker,
    backoffDelayMs: 0,
    nowFn: () => now,
    invokeModelFn: async ({ provider, model }) => {
      attempts.push({ provider, model });
      if (provider === 'ai_studio' && model === TIER_2_CREATIVE_MODEL) {
        const err: any = new Error('429 RESOURCE_EXHAUSTED');
        err.status = 429;
        throw err;
      }
      return { text: 'Studio fallback ok' };
    },
  });
  assert.equal(studioRes.provider, 'ai_studio');
  assert.equal(studioRes.modelUsed, TIER_1_HEAVY_MODEL);
  assert.equal(tracker.isCoolingDown('ai_studio::shared', TIER_2_CREATIVE_MODEL, now + 5000), true);
  assert.equal(tracker.isCoolingDown('vertex_ai::shared', TIER_2_CREATIVE_MODEL, now + 5000), false);

  // Immediately run same task on vertex_ai (with lean profile explicitly checked): gemini-3.8-flash is NOT cooled down on vertex_ai!
  const vertexRes = await executeRoutedGenerateContent({
    task: 'script-generate',
    provider: 'vertex_ai',
    vertexPowerMode: false,
    params: { contents: 'Vertex hook' },
    cooldownTracker: tracker,
    backoffDelayMs: 0,
    nowFn: () => now + 5000,
    invokeModelFn: async ({ provider, model }) => {
      attempts.push({ provider, model });
      return { text: 'Vertex primary ok' };
    },
  });
  assert.equal(vertexRes.provider, 'vertex_ai');
  assert.equal(vertexRes.routingProfile, 'lean');
  assert.equal(vertexRes.modelUsed, TIER_2_CREATIVE_MODEL);
  assert.deepEqual(vertexRes.attemptedModels, [TIER_2_CREATIVE_MODEL]);
});

test('validateVertexInlineMediaBytes enforces 20 MB inline payload limit cleanly', () => {
  assert.equal(validateVertexInlineMediaBytes(12 * 1024 * 1024, 'video file').valid, true);
  assert.equal(validateVertexInlineMediaBytes(MAX_VERTEX_INLINE_MEDIA_BYTES, 'video file').valid, true);
  const tooLarge = validateVertexInlineMediaBytes(MAX_VERTEX_INLINE_MEDIA_BYTES + 1024, 'video file');
  assert.equal(tooLarge.valid, false);
  assert.ok(tooLarge.error?.includes('20 MB'));
});

test('testActiveAiProvider verifies both gemini-3.8-flash and gemini-4-hydrogen on Vertex AI (never flash-lite), gemini-3.5-flash-lite on AI Studio, and isVerifiedAdminUser strictly gates admin access', async () => {
  process.env.GEMINI_API_KEY = process.env.GEMINI_API_KEY || 'AIzaSySharedStudioTestKey12345';
  const probedModelsPower: string[] = [];
  const okCheck = await testActiveAiProvider({
    provider: 'vertex_ai',
    env: { GOOGLE_CLOUD_LOCATION: 'global' },
    invokeModelFn: async ({ provider, model, thinkingLevel }) => {
      assert.equal(provider, 'vertex_ai');
      assert.notEqual(model, TIER_3_UTILITY_MODEL);
      assert.equal(thinkingLevel, 'low');
      probedModelsPower.push(model);
      return { text: 'OK' };
    },
  });
  assert.equal(okCheck.ok, true);
  assert.equal(okCheck.provider, 'vertex_ai');
  assert.equal(okCheck.routingProfile, 'vertex_power');
  assert.equal(okCheck.activeRoutingProfileLabel, 'Vertex Max Power');
  assert.equal(okCheck.providerLabel, 'Vertex AI — global');
  assert.equal(okCheck.modelResponded, TIER_1_HEAVY_MODEL);
  assert.equal(okCheck.status, 'Connected');
  assert.deepEqual(new Set(probedModelsPower), new Set([TIER_2_CREATIVE_MODEL, TIER_1_HEAVY_MODEL]));
  assert.equal(okCheck.checks?.length, 2);

  // Even when vertexPowerMode is OFF on Vertex AI, NEVER probe gemini-3.5-flash-lite
  const leanVertexCheck = await testActiveAiProvider({
    provider: 'vertex_ai',
    vertexPowerMode: false,
    env: { GOOGLE_CLOUD_LOCATION: 'global' },
    invokeModelFn: async ({ provider, model, thinkingLevel }) => {
      assert.equal(provider, 'vertex_ai');
      assert.notEqual(model, TIER_3_UTILITY_MODEL);
      assert.equal(thinkingLevel, 'low');
      return { text: 'OK' };
    },
  });
  assert.equal(leanVertexCheck.ok, true);
  assert.equal(leanVertexCheck.routingProfile, 'lean');
  assert.equal(leanVertexCheck.modelResponded, TIER_2_CREATIVE_MODEL);

  const failCheck = await testActiveAiProvider({
    provider: 'vertex_ai',
    invokeModelFn: async () => {
      throw new Error('403 Billing account not enabled for Vertex AI');
    },
  });
  assert.equal(failCheck.ok, false);
  assert.equal(failCheck.status, 'Error');
  assert.ok(failCheck.error?.includes('Billing account not enabled'));

  // Admin allowlist enforcement
  assert.equal(
    isVerifiedAdminUser({
      email: 'maximrevencode@gmail.com',
      email_verified: true,
      provider: 'google',
      app_metadata: { provider: 'google' },
    }),
    true
  );
  assert.equal(
    isVerifiedAdminUser({
      email: 'maximrevencode@gmail.com',
      email_verified: true,
      is_anonymous: true,
      provider: 'anonymous',
      app_metadata: { provider: 'anonymous' },
    }),
    false
  );
  assert.equal(
    isVerifiedAdminUser({
      email: 'random-user@example.com',
      email_verified: true,
      provider: 'google',
      app_metadata: { provider: 'google' },
    }),
    false
  );
  assert.equal(isVerifiedAdminUser(null), false);
});

test('Auth and config errors (400/401/403/404) halt immediately without cascading or "High traffic" masking', async () => {
  clearAiRouterSessionTelemetryForTests();
  const tracker = new ModelCooldownTracker(DEFAULT_MODEL_COOLDOWN_MS);

  for (const status of [400, 401, 403, 404] as const) {
    let callCount = 0;
    const errMsg =
      status === 403
        ? 'PERMISSION_DENIED: Billing quota project disabled for Vertex AI'
        : `HTTP ${status} upstream failure`;

    await assert.rejects(
      async () => {
        await executeRoutedGenerateContent({
          task: 'script-generate',
          provider: 'vertex_ai',
          params: { contents: 'Test prompt' },
          cooldownTracker: tracker,
          backoffDelayMs: 0,
          invokeModelFn: async () => {
            callCount += 1;
            const err: any = new Error(errMsg);
            err.status = status;
            throw err;
          },
        });
      },
      (err: any) => err?.status === status
    );

    // Must stop immediately on 1st model with zero cascade retries
    assert.equal(callCount, 1);
    const check = isRateLimitOrTransientOverloadError({ status, message: errMsg });
    assert.equal(check.is429, false);
    assert.equal(check.isTransient503, false);
    assert.equal(check.shouldCascade, false);

    // Must NEVER mask 400/401/403/404 as High Traffic
    const uiMsg = sanitizeAiErrorMessageForUi({ status, message: errMsg });
    assert.notEqual(uiMsg, USER_FRIENDLY_EXHAUSTED_MESSAGE);
    assert.equal(uiMsg.toLowerCase().includes('high traffic'), false);

    // Developer diagnostic retains exact HTTP status code + summary
    const adminDiag = formatAdminDiagnosticError({ status, message: errMsg });
    assert.equal(adminDiag.code, status);
    assert.ok(adminDiag.summary.includes(`HTTP ${status}`));
  }

  // Telemetry records last upstream error code & summary
  const telemetry = getAiRouterSessionTelemetry(null);
  assert.equal(telemetry.lastErrorCode, 404);
  assert.equal(telemetry.lastErrorProvider, 'vertex_ai');
  assert.ok(telemetry.lastErrorMessage?.includes('404'));
});

test('Vertex AI hardens escaped private_key newlines, falls back to credentials.project_id, defaults location=global, and omits apiKey', () => {
  const escapedCredsJson = JSON.stringify({
    type: 'service_account',
    project_id: 'json-fallback-project-id',
    client_email: 'runner@json-fallback-project-id.iam.gserviceaccount.com',
    private_key: '-----BEGIN PRIVATE KEY-----\\nABC123\\nDEF456\\n-----END PRIVATE KEY-----\\n',
    private_key_id: 'pk-1',
  });

  const parsed = parseVertexCredentialsJson(escapedCredsJson);
  assert.ok(parsed);
  assert.equal(
    parsed.private_key,
    '-----BEGIN PRIVATE KEY-----\nABC123\nDEF456\n-----END PRIVATE KEY-----\n'
  );
  assert.equal(String(parsed.private_key).includes('\\n'), false);

  // When GOOGLE_CLOUD_PROJECT is empty/unset, project falls back to credentials.project_id
  const cfg = buildGenAIClientConfig({
    provider: 'vertex_ai',
    env: {
      GOOGLE_CLOUD_PROJECT: '',
      GOOGLE_CLOUD_LOCATION: '',
      GOOGLE_VERTEX_CREDENTIALS_JSON: escapedCredsJson,
      GEMINI_API_KEY: 'AIzaSyShouldNotBePassedToVertex',
    },
  });
  assert.equal(cfg.provider, 'vertex_ai');
  assert.equal(cfg.sdkOptions.vertexai, true);
  assert.equal(cfg.sdkOptions.project, 'json-fallback-project-id');
  assert.equal(cfg.sdkOptions.location, 'global');
  assert.equal('apiKey' in cfg.sdkOptions, false);
  assert.equal(
    (cfg.sdkOptions.googleAuthOptions?.credentials as any)?.private_key,
    '-----BEGIN PRIVATE KEY-----\nABC123\nDEF456\n-----END PRIVATE KEY-----\n'
  );

  // Readiness reflects fallback project_id cleanly
  const readiness = inspectAiProviderReadiness({
    GOOGLE_CLOUD_PROJECT: '',
    GOOGLE_VERTEX_CREDENTIALS_JSON: escapedCredsJson,
  });
  assert.equal(readiness.vertexAi.ready, true);
  assert.equal(readiness.vertexAi.projectConfigured, true);
  assert.equal(readiness.vertexAi.projectSource, 'credentials_json');
  assert.equal(readiness.vertexAi.location, 'global');
  assert.equal(readiness.vertexAi.authSource, 'service_account_json');
});

test('parseAdminEmailAllowlist always keeps owner email while merging ADMIN_EMAILS', () => {
  const allowlist = parseAdminEmailAllowlist({
    ADMIN_EMAILS: 'SecondAdmin@Example.com, third@example.com ',
  });
  assert.ok(allowlist.includes('maximrevencode@gmail.com'));
  assert.ok(allowlist.includes('secondadmin@example.com'));
  assert.ok(allowlist.includes('third@example.com'));
});

test('Vertex AI rejects display name GOOGLE_CLOUD_PROJECT ("Default Gemini Project") and falls back cleanly to credentials.project_id when present', () => {
  const saJsonWithProject = JSON.stringify({
    type: 'service_account',
    project_id: 'gen-lang-client-0898335245',
    client_email: 'runner@gen-lang-client-0898335245.iam.gserviceaccount.com',
    private_key: '-----BEGIN PRIVATE KEY-----\\nKEYDATA\\n-----END PRIVATE KEY-----\\n',
    private_key_id: 'pk-2',
  });

  // 1) Display name in GOOGLE_CLOUD_PROJECT + valid project_id inside JSON -> rescues using JSON project_id
  const rescuedCfg = buildGenAIClientConfig({
    provider: 'vertex_ai',
    env: {
      GOOGLE_CLOUD_PROJECT: 'Default Gemini Project',
      GOOGLE_VERTEX_CREDENTIALS_JSON: saJsonWithProject,
    },
  });
  assert.equal(rescuedCfg.sdkOptions.project, 'gen-lang-client-0898335245');

  const rescuedReadiness = inspectAiProviderReadiness({
    GOOGLE_CLOUD_PROJECT: 'Default Gemini Project',
    GOOGLE_VERTEX_CREDENTIALS_JSON: saJsonWithProject,
  });
  assert.equal(rescuedReadiness.vertexAi.ready, true);
  assert.equal(rescuedReadiness.vertexAi.projectSource, 'credentials_json');
  assert.ok(rescuedReadiness.vertexAi.projectWarning?.includes('Default Gemini Project'));

  // 2) Display name in GOOGLE_CLOUD_PROJECT without JSON project_id -> readiness=false and throws clear error
  const invalidAdcReadiness = inspectAiProviderReadiness({
    GOOGLE_CLOUD_PROJECT: 'Default Gemini Project',
    K_SERVICE: 'revencofilms',
  });
  assert.equal(invalidAdcReadiness.vertexAi.ready, false);
  assert.equal(invalidAdcReadiness.vertexAi.projectConfigured, false);
  assert.ok(
    invalidAdcReadiness.vertexAi.missingEnvVars.some((msg) =>
      msg.includes('Default Gemini Project')
    )
  );

  assert.throws(
    () =>
      buildGenAIClientConfig({
        provider: 'vertex_ai',
        env: {
          GOOGLE_CLOUD_PROJECT: 'Default Gemini Project',
          K_SERVICE: 'revencofilms',
        },
      }),
    /lowercase GCP Project ID/
  );
});

test('AI Studio monthly spending cap and byok-validate probes stop in 1 call without cascading to gemini-3.8-flash', async () => {
  clearAiRouterSessionTelemetryForTests();
  process.env.GEMINI_API_KEY = process.env.GEMINI_API_KEY || 'AIzaSySharedStudioTestKey12345';

  const modelsCalled: string[] = [];
  const res = await testActiveAiProvider({
    provider: 'ai_studio',
    invokeModelFn: async ({ model }) => {
      modelsCalled.push(model);
      const err: any = new Error(
        'Your project has exceeded its monthly spending cap. Please go to AI Studio at https://ai.studio/spend to manage your project spend cap.'
      );
      err.status = 429;
      throw err;
    },
  });

  assert.equal(res.ok, false);
  assert.equal(res.errorCode, 429);
  assert.deepEqual(modelsCalled, [TIER_3_UTILITY_MODEL]);
  assert.ok(res.error?.includes('monthly spending cap'));

  // Even on non-probe creative tasks, project-wide monthly spend cap stops immediately instead of retrying another model
  const creativeCalls: string[] = [];
  await assert.rejects(
    async () => {
      await executeRoutedGenerateContent({
        task: 'script-generate',
        provider: 'ai_studio',
        params: { contents: 'Write a hook' },
        backoffDelayMs: 0,
        invokeModelFn: async ({ model }) => {
          creativeCalls.push(model);
          const err: any = new Error(
            'HTTP 429: Your project has exceeded its monthly spending cap at https://ai.studio/spend'
          );
          err.status = 429;
          throw err;
        },
      });
    },
    (err: any) => err?.status === 429
  );
  assert.deepEqual(creativeCalls, [TIER_2_CREATIVE_MODEL]);
});

test('Vertex Max Power profile routes Tier 1 HIGH, Tier 2 MEDIUM, Tier 2 Fast LOW to Hydrogen and Tier 3 LOW to 3.8 Flash while keeping AI Studio & BYOK on lean profile', () => {
  clearServerAiProviderForTests();

  // Default server provider is ai_studio -> lean profile
  assert.equal(resolveActiveAiRoutingProfile(), 'lean');

  // Switch server to vertex_ai with vertexPowerMode ON -> vertex_power
  setServerAiProvider('vertex_ai');
  assert.equal(resolveActiveAiRoutingProfile(), 'vertex_power');

  // Personal BYOK overrides vertex_ai back to ai_studio + lean profile
  assert.equal(
    resolveActiveAiRoutingProfile({ byokApiKey: 'AIzaSyUserPersonalByok999' }),
    'lean'
  );

  // Tier 1 heavy -> gemini-4-hydrogen HIGH -> 3.8 Flash MEDIUM (NEVER 3.5 Flash Lite on Vertex AI)
  const heavyRoute = resolveTaskTierAndCascade('video-analyze', { provider: 'vertex_ai' });
  assert.equal(heavyRoute.routingProfile, 'vertex_power');
  assert.equal(heavyRoute.primaryModel, TIER_1_HEAVY_MODEL);
  assert.equal(heavyRoute.primaryThinking, 'high');
  assert.deepEqual(heavyRoute.cascade, [
    { model: TIER_1_HEAVY_MODEL, thinkingLevel: 'high' },
    { model: TIER_2_CREATIVE_MODEL, thinkingLevel: 'medium' },
  ]);

  // Tier 2 creative -> gemini-4-hydrogen MEDIUM -> 3.8 Flash MEDIUM
  const creativeRoute = resolveTaskTierAndCascade('script-generate', { provider: 'vertex_ai' });
  assert.equal(creativeRoute.routingProfile, 'vertex_power');
  assert.equal(creativeRoute.primaryModel, TIER_1_HEAVY_MODEL);
  assert.equal(creativeRoute.primaryThinking, 'medium');

  // Tier 2 Fast -> gemini-4-hydrogen LOW (never MINIMAL!)
  const fastRoute = resolveTaskTierAndCascade('sparks', { provider: 'vertex_ai' });
  assert.equal(fastRoute.routingProfile, 'vertex_power');
  assert.equal(fastRoute.creativeFast, true);
  assert.equal(fastRoute.primaryModel, TIER_1_HEAVY_MODEL);
  assert.equal(fastRoute.primaryThinking, 'low');

  // Tier 3 utility -> gemini-3.8-flash LOW -> gemini-4-hydrogen LOW (NEVER 3.5 Flash Lite on Vertex AI)
  const utilityRoute = resolveTaskTierAndCascade('json-cleanup', { provider: 'vertex_ai' });
  assert.equal(utilityRoute.routingProfile, 'vertex_power');
  assert.equal(utilityRoute.primaryModel, TIER_2_CREATIVE_MODEL);
  assert.equal(utilityRoute.primaryThinking, 'low');
  assert.deepEqual(utilityRoute.cascade, [
    { model: TIER_2_CREATIVE_MODEL, thinkingLevel: 'low' },
    { model: TIER_1_HEAVY_MODEL, thinkingLevel: 'low' },
  ]);

  // Generous maxOutputTokens & MEDIA_RESOLUTION_HIGH on vertex_power
  assert.ok(resolveMaxOutputTokensForTask('video-analyze', 'vertex_power') >= 8192);
  assert.ok(resolveMaxOutputTokensForTask('script-generate', 'vertex_power') >= 6144);
  const videoCfg = buildSanitizedModelConfig({
    model: TIER_1_HEAVY_MODEL,
    thinkingLevel: 'high',
    task: 'video-analyze',
    routingProfile: 'vertex_power',
    hasVideoPayload: true,
    rawConfig: { temperature: 0.9, maxOutputTokens: 2048 },
  });
  assert.equal(videoCfg.mediaResolution, 'MEDIA_RESOLUTION_HIGH');
  assert.equal((videoCfg.thinkingConfig as any).thinkingLevel, ThinkingLevel.HIGH);
  assert.equal('temperature' in videoCfg, false);
  assert.ok(Number(videoCfg.maxOutputTokens) >= 8192);

  // Toggling vertexPowerMode OFF falls back cleanly to lean even on vertex_ai
  setServerVertexPowerMode(false);
  assert.equal(resolveActiveAiRoutingProfile({ provider: 'vertex_ai' }), 'lean');
  const leanCreative = resolveTaskTierAndCascade('script-generate', { provider: 'vertex_ai' });
  assert.equal(leanCreative.routingProfile, 'lean');
  assert.equal(leanCreative.primaryModel, TIER_2_CREATIVE_MODEL);
  assert.equal(leanCreative.primaryThinking, 'medium');

  // ai_cache hash strictly separates vertex_power from lean for identical inputs
  const powerHash = buildAiCacheHash({
    taskType: 'video-analyze',
    normalizedInput: { videoHash: 'abc123' },
    routingProfile: 'vertex_power',
  });
  const leanHash = buildAiCacheHash({
    taskType: 'video-analyze',
    normalizedInput: { videoHash: 'abc123' },
    routingProfile: 'lean',
  });
  assert.notEqual(powerHash, leanHash);

  clearServerAiProviderForTests();
});

test('Pass C1: buildPrefixCachedSystemInstruction orders Voice DNA -> Creator Memory -> Director Quality Gate -> Dynamic Instructions', () => {
  const voiceBlock = 'VOICE DNA: Direct, 155 WPM';
  const memoryBlock = 'CREATOR MEMORY: Open with 2s visual contrast cut';
  const gateBlock = buildDirectorQualityGatePrefix();
  const dynamicBlock = 'TASK PERSONA: Elite Script Director';

  const combined = buildPrefixCachedSystemInstruction({
    voiceDnaBlock: voiceBlock,
    creatorMemoryBlock: memoryBlock,
    directorQualityGateBlock: gateBlock,
    dynamicInstructions: dynamicBlock,
  });

  const vIdx = combined.indexOf(voiceBlock);
  const mIdx = combined.indexOf(memoryBlock);
  const gIdx = combined.indexOf('DIRECTOR QUALITY GATE');
  const pIdx = combined.indexOf(dynamicBlock);

  assert.ok(vIdx >= 0);
  assert.ok(mIdx > vIdx, 'Creator Memory must appear immediately after Voice DNA');
  assert.ok(gIdx > mIdx, 'Director Quality Gate must appear after Creator Memory');
  assert.ok(pIdx > gIdx, 'Dynamic task instructions must appear after static prefix blocks');

  assert.equal(shouldAttachDirectorQualityGate('script-generate'), true);
  assert.equal(shouldAttachDirectorQualityGate('carousel'), true);
  assert.equal(shouldAttachDirectorQualityGate('director-polish'), true);
  assert.equal(shouldAttachDirectorQualityGate('byok-validate'), false);
  assert.equal(shouldAttachDirectorQualityGate('json-cleanup'), false);
});

test('Pass C1: director-polish and creator-memory-merge route to correct tiers across lean and vertex_power', () => {
  clearServerAiProviderForTests();

  // Lean profile: director-polish -> gemini-4-hydrogen MEDIUM; creator-memory-merge -> gemini-3.5-flash-lite MINIMAL
  const leanPolish = resolveTaskTierAndCascade('director-polish', { provider: 'ai_studio' });
  assert.equal(leanPolish.tier, 'heavy');
  assert.equal(leanPolish.primaryModel, TIER_1_HEAVY_MODEL);
  assert.equal(leanPolish.primaryThinking, 'medium');

  const leanMerge = resolveTaskTierAndCascade('creator-memory-merge', { provider: 'ai_studio' });
  assert.equal(leanMerge.tier, 'utility');
  assert.equal(leanMerge.primaryModel, TIER_3_UTILITY_MODEL);
  assert.equal(leanMerge.primaryThinking, 'minimal');

  // Vertex Max Power profile: director-polish -> gemini-4-hydrogen HIGH; creator-memory-merge -> gemini-3.8-flash LOW
  setServerAiProvider('vertex_ai');
  const powerPolish = resolveTaskTierAndCascade('director-polish', { provider: 'vertex_ai' });
  assert.equal(powerPolish.routingProfile, 'vertex_power');
  assert.equal(powerPolish.primaryModel, TIER_1_HEAVY_MODEL);
  assert.equal(powerPolish.primaryThinking, 'high');

  const powerMerge = resolveTaskTierAndCascade('creator-memory-merge', { provider: 'vertex_ai' });
  assert.equal(powerMerge.routingProfile, 'vertex_power');
  assert.equal(powerMerge.primaryModel, TIER_2_CREATIVE_MODEL);
  assert.equal(powerMerge.primaryThinking, 'low');

  clearServerAiProviderForTests();
});

test('Pass C1: safeStructuredCall strips markdown fences, runs 1-shot json-cleanup self-repair on malformed or MAX_TOKENS output, and returns typed fallback on total failure', async () => {
  clearAiRouterSessionTelemetryForTests();

  assert.equal(
    stripMarkdownCodeFences('```json\n{"title":"Clean Hook"}\n```'),
    '{"title":"Clean Hook"}'
  );

  // 1. Primary returns markdown-wrapped JSON -> stripped and validated in 1 pass without repair
  let calls1 = 0;
  const res1 = await safeStructuredCall<{ title: string; scenes: Array<{ startSec: number; endSec: number }> }>({
    task: 'script-generate',
    contents: 'Generate script',
    responseSchema: { type: 'OBJECT' },
    validate: (raw) => {
      const obj = raw as any;
      if (!obj || typeof obj.title !== 'string' || !Array.isArray(obj.scenes) || obj.scenes.length === 0) {
        return { ok: false, errors: ['Missing title or scenes'] };
      }
      for (const sc of obj.scenes) {
        if (typeof sc.startSec !== 'number' || typeof sc.endSec !== 'number' || sc.startSec >= sc.endSec) {
          return { ok: false, errors: ['Invalid scene bounds: startSec must be < endSec'] };
        }
      }
      return { ok: true };
    },
    buildFallback: () => ({ title: 'Fallback', scenes: [{ startSec: 0, endSec: 3 }] }),
    invokeModelFn: async () => {
      calls1 += 1;
      return {
        text: '```json\n{"title":"Direct Hook","scenes":[{"startSec":0,"endSec":3}]}\n```',
      };
    },
  });
  assert.equal(calls1, 1);
  assert.equal(res1.repaired, false);
  assert.equal(res1.usedFallback, false);
  assert.equal(res1.data.title, 'Direct Hook');

  // 2. Primary clips (MAX_TOKENS / malformed JSON) -> triggers 1-shot json-cleanup self-repair -> succeeds!
  let callIndex2 = 0;
  const res2 = await safeStructuredCall<{ title: string; beats: string[] }>({
    task: 'script-generate',
    contents: 'Generate script',
    responseSchema: { type: 'OBJECT' },
    validate: (raw) => {
      const obj = raw as any;
      if (!obj || typeof obj.title !== 'string' || !Array.isArray(obj.beats) || obj.beats.length === 0) {
        return { ok: false, errors: ['beats must be non-empty array'] };
      }
      return { ok: true };
    },
    buildFallback: () => ({ title: 'Fallback', beats: ['Fallback beat'] }),
    invokeModelFn: async () => {
      callIndex2 += 1;
      if (callIndex2 === 1) {
        return {
          text: '{"title":"Clipped script","beats":["Beat 1"',
          candidates: [{ finishReason: 'MAX_TOKENS' }],
        };
      }
      return {
        text: '{"title":"Repaired Script","beats":["Beat 1","Beat 2"]}',
      };
    },
  });
  assert.equal(callIndex2, 2);
  assert.equal(res2.repaired, true);
  assert.equal(res2.usedFallback, false);
  assert.equal(res2.data.title, 'Repaired Script');

  // 3. Both primary and 1-shot repair fail -> logs lastStructuredFailure in telemetry and returns typed fallback without throwing
  const res3 = await safeStructuredCall<{ title: string; _structuredFallback?: boolean }>({
    task: 'carousel',
    contents: 'Generate carousel',
    responseSchema: { type: 'OBJECT' },
    validate: () => ({ ok: false, errors: ['slides array empty'] }),
    buildFallback: (reason) => ({
      title: `Safe Fallback (${reason.slice(0, 18)})`,
      _structuredFallback: true,
    }),
    invokeModelFn: async () => ({
      text: '{"invalid":true}',
    }),
  });
  assert.equal(res3.usedFallback, true);
  assert.equal(res3.data._structuredFallback, true);

  const telemetry = getAiRouterSessionTelemetry(null);
  assert.equal(telemetry.structuredRepairCount, 1);
  assert.equal(telemetry.structuredFallbackCount, 1);
  assert.ok(telemetry.lastStructuredFailure?.includes('[carousel]'));
});

test('Vertex AI 429 cascades strictly within Vertex AI (gemini-4-hydrogen -> gemini-3.8-flash) and NEVER silently switches to AI Studio', async () => {
  const tracker = new ModelCooldownTracker(DEFAULT_MODEL_COOLDOWN_MS);
  const originalKey = process.env.GEMINI_API_KEY;
  process.env.GEMINI_API_KEY = originalKey || 'AIzaSyFailoverStudioKey123456';

  const errorLogs: string[] = [];
  const origConsoleError = console.error;
  console.error = (...args: unknown[]) => {
    errorLogs.push(args.map(String).join(' '));
  };

  try {
    // 1. Primary Vertex gemini-4-hydrogen hits 429, fallback gemini-3.8-flash succeeds -> zero console.error emitted
    const res1 = await executeRoutedGenerateContent({
      task: 'rewrite-beat',
      provider: 'vertex_ai',
      vertexPowerMode: true,
      params: { contents: 'Rewrite beat 1' },
      cooldownTracker: tracker,
      backoffDelayMs: 0,
      invokeModelFn: async ({ provider, model }) => {
        assert.equal(provider, 'vertex_ai');
        if (model === TIER_1_HEAVY_MODEL) {
          const err: any = new Error('HTTP 429: Resource exhausted. Please try again later.');
          err.status = 429;
          throw err;
        }
        return { text: 'Rewritten beat via Vertex fallback' };
      },
    });
    assert.equal(res1.provider, 'vertex_ai');
    assert.equal(res1.modelUsed, TIER_2_CREATIVE_MODEL);
    assert.equal(errorLogs.length, 0);

    // 2. All Vertex AI models return 429 -> throws AllModelsExhaustedError without silently switching to ai_studio
    const tracker2 = new ModelCooldownTracker(DEFAULT_MODEL_COOLDOWN_MS);
    const providersHit: string[] = [];
    const modelsHit: string[] = [];
    await assert.rejects(
      async () => {
        await executeRoutedGenerateContent({
          task: 'rewrite-beat',
          provider: 'vertex_ai',
          vertexPowerMode: true,
          params: { contents: 'Rewrite beat 2' },
          cooldownTracker: tracker2,
          backoffDelayMs: 0,
          invokeModelFn: async ({ provider, model }) => {
            providersHit.push(provider);
            modelsHit.push(model);
            const err: any = new Error('HTTP 429: Resource exhausted. Please try again later.');
            err.status = 429;
            throw err;
          },
        });
      },
      (err: unknown) => err instanceof AllModelsExhaustedError
    );
    assert.ok(providersHit.every((p) => p === 'vertex_ai'));
    assert.ok(!modelsHit.includes(TIER_3_UTILITY_MODEL));
  } finally {
    console.error = origConsoleError;
    if (originalKey === undefined) {
      delete process.env.GEMINI_API_KEY;
    } else {
      process.env.GEMINI_API_KEY = originalKey;
    }
  }
});

test('Regression: ThinkingLevel.MINIMAL is strictly limited to gemini-3.5-flash-lite and clamped to LOW on gemini-3.8-flash and gemini-4-hydrogen', () => {
  // Both Vertex AI and AI Studio reject THINKING_LEVEL_MINIMAL on gemini-3.8-flash and gemini-4-hydrogen with HTTP 400
  assert.equal(toSdkThinkingLevel(TIER_3_UTILITY_MODEL, 'minimal'), ThinkingLevel.MINIMAL);
  assert.equal(toSdkThinkingLevel(TIER_2_CREATIVE_MODEL, 'minimal'), ThinkingLevel.LOW);
  assert.equal(toSdkThinkingLevel(TIER_1_HEAVY_MODEL, 'minimal'), ThinkingLevel.LOW);

  // Fast interactive path on vertex_power stays strictly on Vertex AI (3.8-flash -> 4-hydrogen, never 3.5-flash-lite)
  const fastVertex = resolveTaskTierAndCascade('questions', {
    routingProfile: 'vertex_power',
    reasoningOverride: 'minimal',
  });
  assert.equal(fastVertex.primaryModel, TIER_2_CREATIVE_MODEL);
  assert.equal(fastVertex.primaryThinking, 'low');
  assert.deepEqual(fastVertex.cascade, [
    { model: TIER_2_CREATIVE_MODEL, thinkingLevel: 'low' },
    { model: TIER_1_HEAVY_MODEL, thinkingLevel: 'low' },
  ]);

  // Lean profile cascades 3.8-flash (low) -> 4-hydrogen (low) -> 3.5-flash-lite (minimal)
  const fastLean = resolveTaskTierAndCascade('questions', {
    routingProfile: 'lean',
    reasoningOverride: 'minimal',
  });
  assert.deepEqual(fastLean.cascade, [
    { model: TIER_2_CREATIVE_MODEL, thinkingLevel: 'low' },
    { model: TIER_1_HEAVY_MODEL, thinkingLevel: 'low' },
    { model: TIER_3_UTILITY_MODEL, thinkingLevel: 'minimal' },
  ]);

  // Sanitized model config clamps even direct 'minimal' input on gemini-3.8-flash to ThinkingLevel.LOW
  const cfg = buildSanitizedModelConfig({
    model: TIER_2_CREATIVE_MODEL,
    thinkingLevel: 'minimal',
    task: 'questions',
  });
  assert.deepEqual(cfg.thinkingConfig, { thinkingLevel: ThinkingLevel.LOW });
});

test('sanitizeVertexRequest enforces per-model capabilities, strips thinkingBudget & gemini-4 sampling params, and attaches safe HTTP 400 diagnostics', async () => {
  // 1. Clamps MINIMAL -> LOW, strips thinkingBudget/thinking_budget, remaps flash-lite -> gemini-3.8-flash
  const s1 = sanitizeVertexRequest(
    TIER_3_UTILITY_MODEL,
    {
      thinkingBudget: 0,
      thinking_budget: 1024,
      thinkingConfig: { thinkingLevel: 'MINIMAL', thinkingBudget: 512 },
      temperature: 0.7,
    },
    { thinkingLevel: 'minimal' }
  );
  assert.equal(s1.model, TIER_2_CREATIVE_MODEL);
  assert.equal(s1.thinkingLevel, 'low');
  assert.equal(s1.location, DEFAULT_VERTEX_LOCATION);
  assert.deepEqual(s1.config.thinkingConfig, { thinkingLevel: ThinkingLevel.LOW });
  assert.equal('thinkingBudget' in s1.config, false);
  assert.equal('thinking_budget' in s1.config, false);
  assert.equal('thinkingBudget' in (s1.config.thinkingConfig as Record<string, unknown>), false);

  // 2. Strips temperature/topP/topK on gemini-4-hydrogen
  const s2 = sanitizeVertexRequest(
    TIER_1_HEAVY_MODEL,
    { temperature: 0.9, topP: 0.95, topK: 40, thinkingBudget: 0 },
    { thinkingLevel: 'high' }
  );
  assert.equal(s2.model, TIER_1_HEAVY_MODEL);
  assert.equal(s2.thinkingLevel, 'high');
  assert.equal('temperature' in s2.config, false);
  assert.equal('topP' in s2.config, false);
  assert.equal('topK' in s2.config, false);

  // 3. HTTP 400 INVALID_ARGUMENT is non-retryable and returns safe diagnostic details (status, model, location, short message)
  let attempts = 0;
  let caught: unknown = null;
  try {
    await executeRoutedGenerateContent({
      task: 'questions',
      provider: 'vertex_ai',
      vertexPowerMode: true,
      reasoningOverride: 'minimal',
      params: { contents: 'Generate sparks' },
      backoffDelayMs: 0,
      invokeModelFn: async () => {
        attempts += 1;
        const err: any = new Error(
          '{"error":{"code":400,"status":"INVALID_ARGUMENT","message":"Invalid responseSchema field foo"}}'
        );
        err.status = 400;
        throw err;
      },
    });
  } catch (err) {
    caught = err;
  }
  assert.equal(attempts, 1, 'HTTP 400 must not retry or cascade');
  const uiMsg = sanitizeAiErrorMessageForUi(caught);
  assert.ok(uiMsg.includes('HTTP 400'), `Expected HTTP 400 in message, got: ${uiMsg}`);
  assert.ok(uiMsg.includes(TIER_2_CREATIVE_MODEL), `Expected model ID in message, got: ${uiMsg}`);
  assert.ok(uiMsg.includes('Invalid responseSchema field foo'), `Expected Google error reason, got: ${uiMsg}`);

  // 4. runVertexAiDiagnostics checks BOTH gemini-3.8-flash (LOW) and gemini-4-hydrogen (LOW)
  const diag = await runVertexAiDiagnostics({
    env: { GOOGLE_CLOUD_LOCATION: 'global' },
    invokeModelFn: async ({ model, thinkingLevel }) => {
      assert.equal(thinkingLevel, 'low');
      assert.ok(model === TIER_2_CREATIVE_MODEL || model === TIER_1_HEAVY_MODEL);
      return { text: 'OK' };
    },
  });
  assert.equal(diag.ok, true);
  assert.equal(diag.checks.length, 2);
  assert.deepEqual(
    diag.checks.map((c) => c.model),
    [TIER_2_CREATIVE_MODEL, TIER_1_HEAVY_MODEL]
  );
});

test('getAiProviderDefaultFromEnv prefers vertex_ai when Vertex credentials exist even if GEMINI_API_KEY is set, and respects AI_PROVIDER_DEFAULT', () => {
  const vertexCredJson = JSON.stringify({
    type: 'service_account',
    project_id: 'ytm-vertex-prod',
    client_email: 'vertex@ytm-vertex-prod.iam.gserviceaccount.com',
    private_key: '-----BEGIN PRIVATE KEY-----\nMIIEvQIBADANBgkqhkiG9w0BAQEFAASCBKcwggSjAgEAAoIBAQC\n-----END PRIVATE KEY-----\n',
  });

  // 1. Both Vertex AI credentials and GEMINI_API_KEY exist, AI_PROVIDER_DEFAULT unset -> vertex_ai
  assert.equal(
    getAiProviderDefaultFromEnv({
      GOOGLE_VERTEX_CREDENTIALS_JSON: vertexCredJson,
      GOOGLE_CLOUD_PROJECT: 'ytm-vertex-prod',
      GEMINI_API_KEY: 'AIzaSyBothConfigured123456',
    }),
    'vertex_ai'
  );

  // 2. Explicit AI_PROVIDER_DEFAULT=ai_studio still overrides cleanly
  assert.equal(
    getAiProviderDefaultFromEnv({
      AI_PROVIDER_DEFAULT: 'ai_studio',
      GOOGLE_VERTEX_CREDENTIALS_JSON: vertexCredJson,
      GOOGLE_CLOUD_PROJECT: 'ytm-vertex-prod',
      GEMINI_API_KEY: 'AIzaSyBothConfigured123456',
    }),
    'ai_studio'
  );
});

test('executeRoutedGenerateContent and safeStructuredCall wire AbortController timeouts and cancel cleanly', async () => {
  // 1. executeRoutedGenerateContent aborts slow calls cleanly via attemptController.signal
  let routedAbortSignal: AbortSignal | undefined;
  let routedInvokeCount = 0;
  await assert.rejects(
    async () => {
      await executeRoutedGenerateContent({
        task: 'questions',
        provider: 'vertex_ai',
        timeoutMs: 1000,
        backoffDelayMs: 0,
        params: { contents: 'Slow call test' },
        invokeModelFn: async ({ requestParams }) => {
          routedInvokeCount += 1;
          routedAbortSignal = requestParams?.config?.abortSignal;
          return await new Promise((_resolve, reject) => {
            routedAbortSignal?.addEventListener(
              'abort',
              () => reject(new Error('Aborted by signal')),
              { once: true }
            );
          });
        },
      });
    },
    (err: unknown) => err instanceof Error && /timed out/i.test(err.message)
  );
  assert.equal(routedInvokeCount, 1);
  assert.equal(routedAbortSignal?.aborted, true);

  // 2. safeStructuredCall aborts slow calls cleanly via deadlineController.signal and returns typed fallback
  let structuredAbortSignal: AbortSignal | undefined;
  const startedAt = Date.now();
  const structuredRes = await safeStructuredCall<{ title: string }>({
    task: 'questions',
    provider: 'vertex_ai',
    contents: 'Slow structured call test',
    timeoutMs: 1000,
    backoffDelayMs: 0,
    validate: () => ({ ok: true }),
    buildFallback: (reason) => ({ title: `Fallback: ${reason}` }),
    invokeModelFn: async ({ requestParams }) => {
      structuredAbortSignal = requestParams?.config?.abortSignal;
      return await new Promise(() => {});
    },
  });
  assert.equal(structuredRes.ok, false);
  assert.equal(structuredRes.usedFallback, true);
  assert.equal(structuredAbortSignal?.aborted, true);
  assert.ok(/timed out|longer than expected/i.test(structuredRes.failureReason || ''));
  assert.ok(Date.now() - startedAt < 2500);
});

test('resolveDefaultAiTimeoutMs gives script-generate 75s and raw DOMException("This operation was aborted") never leaks to UI', async () => {
  assert.equal(DEFAULT_SCRIPT_GENERATION_AI_TIMEOUT_MS, 75_000);
  assert.equal(resolveDefaultAiTimeoutMs('creative', 'script-generate'), 75_000);
  assert.equal(resolveDefaultAiTimeoutMs('creative', 'script-revise'), 75_000);
  assert.equal(resolveDefaultAiTimeoutMs('creative', 'script-from-chat'), 75_000);
  assert.equal(resolveDefaultAiTimeoutMs('creative', 'questions'), 30_000);
  assert.equal(resolveDefaultAiTimeoutMs('heavy', 'video-analyze'), 60_000);

  // Corrective retry reasoningOverride: 'minimal' on Vertex AI stays strictly on Vertex gemini-3.8-flash (low)
  const fastRepairRoute = resolveTaskTierAndCascade('script-generate', {
    provider: 'vertex_ai',
    routingProfile: 'vertex_power',
    reasoningOverride: 'minimal',
  });
  assert.equal(fastRepairRoute.primaryModel, TIER_2_CREATIVE_MODEL);
  assert.equal(fastRepairRoute.primaryThinking, 'low');

  // sanitizeAiErrorMessageForUi translates raw DOMException("This operation was aborted") cleanly
  const rawAbort = new DOMException('This operation was aborted', 'AbortError');
  const sanitized = sanitizeAiErrorMessageForUi(rawAbort);
  assert.equal(sanitized.includes('This operation was aborted'), false);
  assert.match(sanitized, /took longer than expected/i);

  // safeStructuredCall when invokeModelFn rejects with raw DOMException("This operation was aborted") on deadline abort
  const structuredAbortRes = await safeStructuredCall<{ ok: boolean }>({
    task: 'script-generate',
    provider: 'vertex_ai',
    contents: 'Long 90s script timeout simulation',
    timeoutMs: 1000,
    backoffDelayMs: 0,
    validate: () => ({ ok: true }),
    buildFallback: () => ({ ok: false }),
    invokeModelFn: async ({ requestParams }) => {
      const sig = requestParams?.config?.abortSignal;
      return await new Promise((_resolve, reject) => {
        sig?.addEventListener(
          'abort',
          () => reject(new DOMException('This operation was aborted', 'AbortError')),
          { once: true }
        );
      });
    },
  });
  assert.equal(structuredAbortRes.ok, false);
  assert.equal(structuredAbortRes.usedFallback, true);
  assert.equal(
    String(structuredAbortRes.failureReason || '').includes('This operation was aborted'),
    false,
    `failureReason must never leak raw "This operation was aborted", got: ${structuredAbortRes.failureReason}`
  );
  assert.match(structuredAbortRes.failureReason || '', /took longer than expected/i);
});







