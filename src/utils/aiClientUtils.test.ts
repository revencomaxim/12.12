import test from 'node:test';
import assert from 'node:assert/strict';
import {
  aiFetch,
  AiRequestDebouncer,
  clearRateLimitNotice,
  getActiveReasoningLevel,
  getCurrentRateLimitNotice,
  isAiApiEndpoint,
  notifyRateLimitExceeded,
  REASONING_LEVEL_HEADER,
  resolveCloudReasoningLevel,
  setActiveReasoningLevel,
  setAiAuthTokenProvider,
  subscribeRateLimitEvents,
} from './aiClientUtils';

test('isAiApiEndpoint classifies AI POST routes and skips health/upload/OAuth routes', () => {
  assert.equal(isAiApiEndpoint('/api/ai', 'POST'), true);
  assert.equal(isAiApiEndpoint('/api/brainstorm/ideas', 'POST'), true);
  assert.equal(isAiApiEndpoint('/api/director/chat', 'POST'), true);
  assert.equal(isAiApiEndpoint('/api/music/generate', 'POST'), true);
  assert.equal(isAiApiEndpoint('/api/video/jobs/job-1/start', 'POST'), true);

  assert.equal(isAiApiEndpoint('/api/health', 'GET'), false);
  assert.equal(isAiApiEndpoint('/api/health', 'POST'), false);
  assert.equal(isAiApiEndpoint('/api/video/upload-chunk', 'POST'), false);
  assert.equal(isAiApiEndpoint('/api/video/jobs/job-1/chunk', 'POST'), false);
  assert.equal(isAiApiEndpoint('/api/video/jobs/job-1/init', 'POST'), false);
  assert.equal(isAiApiEndpoint('/api/google/export', 'POST'), false);
  assert.equal(isAiApiEndpoint('/api/video/job/123', 'GET'), false);
});

test('AiRequestDebouncer blocks duplicate rapid clicks and in-flight duplicates', () => {
  const debouncer = new AiRequestDebouncer(700);
  const key = debouncer.buildKey('/api/ai', '{"prompt":"hook"}');
  const t0 = 1_700_000_000_000;

  assert.equal(debouncer.tryAcquire(key, t0).allowed, true);
  // While in-flight, duplicate is blocked
  assert.equal(debouncer.tryAcquire(key, t0 + 100).allowed, false);

  debouncer.release(key);
  // Still inside 700ms debounce cooldown
  const cooldownBlocked = debouncer.tryAcquire(key, t0 + 300);
  assert.equal(cooldownBlocked.allowed, false);
  assert.ok(cooldownBlocked.retryAfterMs >= 350);

  // After 700ms window passes, request is allowed again
  assert.equal(debouncer.tryAcquire(key, t0 + 750).allowed, true);
  debouncer.release(key);
});

test('reasoning level accessor and rate-limit event bus work cleanly', () => {
  assert.equal(setActiveReasoningLevel('HIGH'), 'HIGH');
  assert.equal(getActiveReasoningLevel(), 'HIGH');
  assert.equal(setActiveReasoningLevel('LOW'), 'LOW');

  let receivedSeconds = 0;
  const unsub = subscribeRateLimitEvents((notice) => {
    receivedSeconds = notice?.retryAfterSeconds ?? 0;
  });

  const notice = notifyRateLimitExceeded('/api/ai', 18, 'Rate limit hit', 1_700_000_000_000);
  assert.equal(receivedSeconds, 18);
  assert.equal(getCurrentRateLimitNotice()?.endpoint, '/api/ai');
  assert.equal(notice.expiresAt, 1_700_000_018_000);

  clearRateLimitNotice();
  assert.equal(receivedSeconds, 0);
  assert.equal(getCurrentRateLimitNotice(), null);
  unsub();
});

test('aiFetch injects active reasoning header, debounces duplicates, and emits 429 cooldown notices', async () => {
  clearRateLimitNotice();
  setActiveReasoningLevel('HIGH');

  let observedHeader: string | null = null;
  const mockFetch: typeof fetch = async (_input, init) => {
    observedHeader = new Headers(init?.headers).get(REASONING_LEVEL_HEADER);
    return new Response(JSON.stringify({ ok: true }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  };

  const debouncer = new AiRequestDebouncer(500);
  const res1 = await aiFetch(
    '/api/ai',
    { method: 'POST', body: JSON.stringify({ prompt: 'test' }) },
    { fetchImpl: mockFetch, debouncer }
  );
  assert.equal(res1.status, 200);
  assert.equal(observedHeader, 'HIGH');

  // Immediate duplicate call is debounced cleanly without hitting network
  const resDup = await aiFetch(
    '/api/ai',
    { method: 'POST', body: JSON.stringify({ prompt: 'test' }) },
    { fetchImpl: mockFetch, debouncer }
  );
  assert.equal(resDup.status, 429);

  // Server 429 emits global cooldown notice
  const rateLimitedFetch: typeof fetch = async () =>
    new Response(
      JSON.stringify({ error: 'Free-tier limit hit', retryAfterSeconds: 25 }),
      { status: 429, headers: { 'Content-Type': 'application/json', 'Retry-After': '25' } }
    );

  const res429 = await aiFetch(
    '/api/brainstorm/ideas',
    { method: 'POST', body: JSON.stringify({ topic: 'lighting' }) },
    { fetchImpl: rateLimitedFetch, debouncer: new AiRequestDebouncer(0) }
  );
  assert.equal(res429.status, 429);
  assert.equal(getCurrentRateLimitNotice()?.retryAfterSeconds, 25);
  assert.equal(getCurrentRateLimitNotice()?.endpoint, '/api/brainstorm/ideas');

  clearRateLimitNotice();
  setActiveReasoningLevel('LOW');
});

test('resolveCloudReasoningLevel preserves HIGH and honors explicit cloud reasoningLevel', () => {
  // Explicit cloud reasoningLevel always wins
  assert.equal(resolveCloudReasoningLevel('LOW', 'HIGH', false), 'HIGH');
  assert.equal(resolveCloudReasoningLevel('HIGH', 'MEDIUM', false), 'MEDIUM');
  assert.equal(resolveCloudReasoningLevel('HIGH', 'LOW', true), 'LOW');

  // Legacy cloud doc without reasoningLevel field must NEVER snap HIGH back to MEDIUM
  assert.equal(resolveCloudReasoningLevel('HIGH', undefined, false), 'HIGH');
  assert.equal(resolveCloudReasoningLevel('MEDIUM', undefined, false), 'MEDIUM');
  assert.equal(resolveCloudReasoningLevel('LOW', undefined, false), 'MEDIUM');
  assert.equal(resolveCloudReasoningLevel('HIGH', undefined, true), 'LOW');
});

test('aiFetch transparently retries transient 503/short-429 responses and clears notices on recovery', async () => {
  notifyRateLimitExceeded('/api/ai', 10, 'Previous transient limit', Date.now());
  let attempts = 0;
  const recoveringFetch: typeof fetch = async () => {
    attempts++;
    if (attempts === 1) {
      return new Response(JSON.stringify({ error: 'Busy', retryAfterSeconds: 1 }), {
        status: 503,
        headers: { 'Content-Type': 'application/json', 'Retry-After': '1' },
      });
    }
    return new Response(JSON.stringify({ ok: true }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  };

  const res = await aiFetch(
    '/api/ai',
    { method: 'POST', body: JSON.stringify({ prompt: 'retry-test' }) },
    { fetchImpl: recoveringFetch, debouncer: new AiRequestDebouncer(0) }
  );
  assert.equal(attempts, 2);
  assert.equal(res.status, 200);
  assert.equal(getCurrentRateLimitNotice(), null);
});

test('aiFetch attaches Authorization Bearer token on non-AI GET /api/* endpoints', async () => {
  setAiAuthTokenProvider(async () => 'firebase-test-jwt-123');
  let observedAuth: string | null = null;
  const mockFetch: typeof fetch = async (_input, init) => {
    observedAuth = new Headers(init?.headers).get('Authorization');
    return new Response(JSON.stringify({ metrics: {}, pendingCount: 0 }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  };

  try {
    const res = await aiFetch(
      '/api/instagram/videos/metrics?shortcodes=Dgndn7MugQJ',
      undefined,
      { fetchImpl: mockFetch, debouncer: new AiRequestDebouncer(0) }
    );
    assert.equal(res.status, 200);
    assert.equal(observedAuth, 'Bearer firebase-test-jwt-123');
  } finally {
    setAiAuthTokenProvider(null);
  }
});

