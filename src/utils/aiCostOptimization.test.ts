import test from 'node:test';
import assert from 'node:assert/strict';
import {
  GeminiKeyPool,
  HYDROGEN_MODEL,
  ResponseTtlCache,
  SlidingWindowRateLimiter,
  buildCompactCacheKey,
  buildSvgConceptArtDataUrl,
  compactPromptWhitespace,
  getChatThinkingTierForModel,
  getDefaultReasoningLevelForTask,
  getMaxOutputTokensForTask,
  getModelRouteForTask,
  getSafeThinkingTier,
  normalizeReasoningLevel,
  parseGeminiApiKeyPool,
  parseRetryAfterSeconds,
  resolveChatBudgetConfig,
  resolveEffectiveMaxOutputTokens,
  trimChatHistoryForBudget,
} from './aiCostOptimization';

test('model lock enforces gemini-4-hydrogen across every task and reasoning level', () => {
  const allTasks = [
    'sparks',
    'questions',
    'ideas',
    'script-generate',
    'rewrite-beat',
    'style-analyze',
    'transcribe',
    'video-analyze',
    'director-tool',
    'script-learning',
    'carousel',
    'scene-director',
    'soundtrack',
    'storyboard-art',
    'voice-turn',
    'chat',
    'general',
  ] as const;

  for (const task of allTasks) {
    for (const level of ['LOW', 'MEDIUM', 'HIGH'] as const) {
      const route = getModelRouteForTask(task, { reasoningLevel: level });
      assert.equal(route.primaryModel, 'gemini-4-hydrogen');
      assert.equal(route.fallbackModel, 'gemini-4-hydrogen');
      assert.equal(route.primaryThinking, level);
      assert.ok(['LOW', 'MEDIUM', 'HIGH'].includes(route.fallbackThinking));
    }
  }
});

test('getSafeThinkingTier never outputs MINIMAL and normalizes to LOW/MEDIUM/HIGH', () => {
  assert.equal(getSafeThinkingTier(HYDROGEN_MODEL, 'MINIMAL'), 'LOW');
  assert.equal(getSafeThinkingTier(HYDROGEN_MODEL, 'LOW'), 'LOW');
  assert.equal(getSafeThinkingTier(HYDROGEN_MODEL, 'MEDIUM'), 'MEDIUM');
  assert.equal(getSafeThinkingTier(HYDROGEN_MODEL, 'HIGH'), 'HIGH');
  assert.equal(normalizeReasoningLevel('high'), 'HIGH');
  assert.equal(normalizeReasoningLevel('invalid', 'MEDIUM'), 'MEDIUM');
});

test('default task reasoning uses LOW for fast UI tasks and MEDIUM for complex tasks', () => {
  assert.equal(getDefaultReasoningLevelForTask('sparks'), 'LOW');
  assert.equal(getDefaultReasoningLevelForTask('questions'), 'LOW');
  assert.equal(getDefaultReasoningLevelForTask('rewrite-beat'), 'LOW');
  assert.equal(getDefaultReasoningLevelForTask('transcribe'), 'LOW');
  assert.equal(getDefaultReasoningLevelForTask('script-generate'), 'MEDIUM');
  assert.equal(getDefaultReasoningLevelForTask('video-analyze'), 'MEDIUM');
  assert.equal(getDefaultReasoningLevelForTask('scene-director'), 'MEDIUM');
});

test('resolveChatBudgetConfig always locks model to gemini-4-hydrogen and scales by reasoning level', () => {
  const low = resolveChatBudgetConfig('any-legacy-model', 'LOW');
  assert.equal(low.model, 'gemini-4-hydrogen');
  assert.equal(low.thinkingTier, 'LOW');
  assert.equal(low.maxMessages, 8);
  assert.equal(low.effectiveMaxOutputTokens, low.maxOutputTokens);

  const medium = resolveChatBudgetConfig('any-legacy-model', 'MEDIUM');
  assert.equal(medium.model, 'gemini-4-hydrogen');
  assert.equal(medium.thinkingTier, 'MEDIUM');
  assert.ok(medium.maxOutputTokens > low.maxOutputTokens);
  assert.equal(medium.effectiveMaxOutputTokens, medium.maxOutputTokens);

  const high = resolveChatBudgetConfig('any-legacy-model', 'HIGH');
  assert.equal(high.model, 'gemini-4-hydrogen');
  assert.equal(high.thinkingTier, 'HIGH');
  assert.ok(high.maxOutputTokens > medium.maxOutputTokens);
  assert.ok(high.maxOutputTokens >= 16384);
  assert.equal(high.effectiveMaxOutputTokens, undefined);
});

test('getMaxOutputTokensForTask and resolveEffectiveMaxOutputTokens prevent HIGH thinking starvation', () => {
  assert.ok(
    getMaxOutputTokensForTask('script-generate', 'LOW') <
      getMaxOutputTokensForTask('script-generate', 'MEDIUM')
  );
  assert.ok(
    getMaxOutputTokensForTask('script-generate', 'MEDIUM') <
      getMaxOutputTokensForTask('script-generate', 'HIGH')
  );
  assert.ok(getMaxOutputTokensForTask('script-generate', 'LOW') >= 4000);
  assert.ok(getMaxOutputTokensForTask('sparks', 'HIGH') >= 16384);

  // HIGH reasoning must omit restrictive maxOutputTokens so reasoning tokens never truncate responses
  assert.equal(resolveEffectiveMaxOutputTokens('sparks', 'HIGH'), undefined);
  assert.equal(resolveEffectiveMaxOutputTokens('script-generate', 'HIGH', 4096), undefined);
  assert.equal(resolveEffectiveMaxOutputTokens('chat', 'HIGH'), undefined);
  assert.ok((resolveEffectiveMaxOutputTokens('sparks', 'LOW') ?? 0) > 0);
  assert.ok((resolveEffectiveMaxOutputTokens('sparks', 'MEDIUM') ?? 0) > (resolveEffectiveMaxOutputTokens('sparks', 'LOW') ?? 0));
});

test('SlidingWindowRateLimiter enforces burst and per-minute free-tier rate limits cleanly', () => {
  const limiter = new SlidingWindowRateLimiter({
    maxPerWindow: 5,
    windowMs: 60_000,
    maxBurst: 2,
    burstWindowMs: 5_000,
  });

  const t0 = 1_700_000_000_000;
  assert.equal(limiter.check('ip-1', t0).allowed, true);
  assert.equal(limiter.check('ip-1', t0 + 1000).allowed, true);

  // 3rd request within 5s hits burst limit
  const burstBlocked = limiter.check('ip-1', t0 + 2000);
  assert.equal(burstBlocked.allowed, false);
  assert.equal(burstBlocked.reason, 'burst');
  assert.ok(burstBlocked.retryAfterSeconds >= 3);

  // After burst window passes, can continue until window limit (5)
  assert.equal(limiter.check('ip-1', t0 + 6000).allowed, true);
  assert.equal(limiter.check('ip-1', t0 + 7000).allowed, true);
  assert.equal(limiter.check('ip-1', t0 + 13000).allowed, true);

  // 6th request in 60s window hits window limit
  const windowBlocked = limiter.check('ip-1', t0 + 20000);
  assert.equal(windowBlocked.allowed, false);
  assert.equal(windowBlocked.reason, 'window');
  assert.ok(windowBlocked.retryAfterSeconds >= 40);

  // Separate client IP is unaffected
  assert.equal(limiter.check('ip-2', t0 + 20000).allowed, true);
});

test('parseRetryAfterSeconds reads numeric headers, strings, and error text delays', () => {
  assert.equal(parseRetryAfterSeconds('15', '', 20), 15);
  assert.equal(parseRetryAfterSeconds(null, 'Please retry in 32.4s before calling again', 20), 33);
  assert.equal(parseRetryAfterSeconds(null, 'RESOURCE_EXHAUSTED', 20), 20);
});

test('buildSvgConceptArtDataUrl outputs valid base64 SVG data URL with escaped text', () => {
  const dataUrl = buildSvgConceptArtDataUrl({
    shotLabel: 'Low Angle <Rack> & Rim',
    locationLabel: 'Free Weights Floor 1',
    cameraSpec: '24mm · 24fps · 1/50',
    lightingCue: 'Overhead practical key + shadow rim',
    foregroundCue: 'Rack uprights framing silhouette',
    compositionType: 'low-angle',
    primaryHex: '#1A3944',
    accentHex: '#F28C28',
    shadowHex: '#070B0E',
    lightOriginX: 25,
    lightOriginY: 18,
    subjectX: 52,
    subjectY: 56,
  });

  assert.ok(dataUrl.startsWith('data:image/svg+xml;base64,'));
  const decoded = Buffer.from(dataUrl.replace('data:image/svg+xml;base64,', ''), 'base64').toString('utf-8');
  assert.ok(decoded.includes('<svg'));
  assert.ok(decoded.includes('Low Angle &lt;Rack&gt; &amp; Rim'));
});

test('compactPromptWhitespace, getChatThinkingTierForModel, trimChatHistoryForBudget, and ResponseTtlCache work', () => {
  assert.equal(compactPromptWhitespace('  Line 1   \n\n\n\nLine 2  '), 'Line 1\n\nLine 2');
  assert.equal(getChatThinkingTierForModel(HYDROGEN_MODEL, 'HIGH'), 'HIGH');

  const longHistory = Array.from({ length: 20 }, (_, i) => ({
    role: i % 2 === 0 ? 'user' : 'model',
    text: `msg-${i} ` + 'x'.repeat(2500),
  }));
  const trimmed = trimChatHistoryForBudget(longHistory, {
    maxMessages: 6,
    maxCharsPerMessage: 500,
    maxTotalChars: 1600,
  });
  assert.equal(trimmed.length, 3);
  assert.ok(trimmed[0].text.startsWith('msg-17'));

  const cache = new ResponseTtlCache<string[]>(2);
  const t0 = 1_700_000_000_000;
  const k1 = buildCompactCacheKey(['Fitness', 'Blueprint', 40]);
  cache.set(k1, ['a', 'b'], 10_000, t0);
  assert.deepEqual(cache.get(k1, t0 + 5_000)?.value, ['a', 'b']);
  assert.equal(cache.get(k1, t0 + 10_000), null);
});

test('parseGeminiApiKeyPool & GeminiKeyPool rotate cleanly and skip rate-limited keys', () => {
  const keys = parseGeminiApiKeyPool({
    GEMINI_API_KEY: 'key-alpha',
    GEMINI_API_KEYS: 'key-alpha, key-beta\nkey-gamma',
    GEMINI_API_KEY_1: 'MY_GEMINI_API_KEY',
    GEMINI_API_KEY_2: 'key-delta',
  });
  assert.deepEqual(keys, ['key-alpha', 'key-beta', 'key-gamma', 'key-delta']);

  const pool = new GeminiKeyPool(keys);
  const t0 = 1_700_000_000_000;
  assert.equal(pool.pickKey(t0), 'key-alpha');
  assert.equal(pool.pickKey(t0), 'key-beta');

  pool.markRateLimited('key-gamma', 20_000, t0);
  const nextPicked = pool.pickKey(t0);
  assert.equal(nextPicked, 'key-delta');

  pool.clearCooldown('key-gamma');
  assert.equal(pool.pickKey(t0, new Set(['key-alpha', 'key-beta', 'key-delta'])), 'key-gamma');
});
