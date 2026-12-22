import assert from 'node:assert/strict';
import test from 'node:test';
import {
  BRIEF_COPILOT_MAX_CHIP_CHARS,
  BRIEF_COPILOT_MAX_FOLLOWUP_CHIPS,
  BRIEF_COPILOT_MAX_HISTORY_TURNS,
  BRIEF_COPILOT_MODEL,
  BRIEF_COPILOT_RATE_LIMIT_MAX,
  BRIEF_COPILOT_RATE_LIMIT_WINDOW_MS,
  BriefCopilotRateLimiter,
  generateBriefCopilotReply,
  handleBriefCopilotRequest,
  parseBriefCopilotRequest,
  sanitizeBriefSuggestedPatch,
  sanitizeFollowUpChips,
} from './briefCopilotService.ts';

function createMockRes() {
  const headers: Record<string, string> = {};
  let statusCode = 200;
  let body: unknown = null;
  return {
    setHeader(name: string, value: string) {
      headers[name.toLowerCase()] = value;
      return this;
    },
    status(code: number) {
      statusCode = code;
      return this;
    },
    json(payload: unknown) {
      body = payload;
      return this;
    },
    getStatus: () => statusCode,
    getBody: () => body as Record<string, unknown>,
    getHeader: (name: string) => headers[name.toLowerCase()],
  };
}

test('handleBriefCopilotRequest returns 401 AUTH_REQUIRED when unauthenticated', async () => {
  const req = { body: { userMessage: 'Give me 3 raw hooks' } } as any;
  const res = createMockRes();
  await handleBriefCopilotRequest(req, res as any);

  assert.equal(res.getStatus(), 401);
  assert.equal(res.getBody().ok, false);
  assert.equal(res.getBody().code, 'AUTH_REQUIRED');
});

test('parseBriefCopilotRequest rejects empty userMessage with 400 INVALID_INPUT', async () => {
  const req = {
    verifiedActor: { uid: 'user-empty' },
    body: { userMessage: '   ' },
  } as any;
  const res = createMockRes();
  await handleBriefCopilotRequest(req, res as any);

  assert.equal(res.getStatus(), 400);
  assert.equal(res.getBody().code, 'INVALID_INPUT');
});

test('parseBriefCopilotRequest caps history at last 8 turns', () => {
  const history = Array.from({ length: 14 }, (_, idx) => ({
    role: idx % 2 === 0 ? 'user' : 'assistant',
    text: `Turn ${idx + 1}`,
  }));

  const parsed = parseBriefCopilotRequest({
    userMessage: 'Tighten the hook',
    mode: 'express',
    history,
  });

  assert.equal(parsed.history.length, BRIEF_COPILOT_MAX_HISTORY_TURNS);
  assert.equal(parsed.history[0]?.text, 'Turn 7');
  assert.equal(parsed.history[7]?.text, 'Turn 14');
});

test('sanitizeBriefSuggestedPatch strips non-whitelisted keys and snaps targetDurationSec', () => {
  const raw = JSON.parse(
    JSON.stringify({
      expressTopic: 'Stop editing for 4 hours on dead hooks',
      expressProof: 'Doubled average watch time to 21s',
      targetDurationSec: 38,
      patchSummary: 'Sharpens topic + watch-time proof',
      isAdmin: true,
      credits: 99999,
      randomField: 'drop-me',
      __proto__: { polluted: true },
    })
  );

  const sanitized = sanitizeBriefSuggestedPatch(raw);
  assert.ok(sanitized);
  assert.equal(sanitized.expressTopic, 'Stop editing for 4 hours on dead hooks');
  assert.equal(sanitized.expressProof, 'Doubled average watch time to 21s');
  assert.equal(sanitized.targetDurationSec, 35);
  assert.equal(sanitized.patchSummary, 'Sharpens topic + watch-time proof');
  assert.equal('isAdmin' in sanitized, false);
  assert.equal('credits' in sanitized, false);
  assert.equal('randomField' in sanitized, false);
  assert.equal(({} as Record<string, unknown>).polluted, undefined);
});

test('sanitizeFollowUpChips enforces max 3 unique chips and <= 32 chars each', () => {
  const chips = sanitizeFollowUpChips([
    'Make hook punchier',
    'make hook punchier',
    'This follow up chip label is way longer than thirty two characters',
    'Flip to contrarian take',
    'Fourth chip should drop',
  ]);

  assert.equal(chips.length, BRIEF_COPILOT_MAX_FOLLOWUP_CHIPS);
  assert.equal(chips[0], 'Make hook punchier');
  for (const chip of chips) {
    assert.ok(chip.length <= BRIEF_COPILOT_MAX_CHIP_CHARS, `chip too long: "${chip}"`);
  }
});

test('handleBriefCopilotRequest returns structured payload with X-Credits-Deducted: 0', async () => {
  const limiter = new BriefCopilotRateLimiter(20, BRIEF_COPILOT_RATE_LIMIT_WINDOW_MS);
  let capturedPrompt = '';

  const req = {
    verifiedActor: { uid: 'creator-1' },
    body: {
      userMessage: 'Give me 3 raw hooks for my niche',
      mode: 'express',
      sourceReel: {
        creatorHandle: 'hormozi',
        caption: 'Why nobody finishes your reels',
        views: 420000,
      },
      creatorDna: {
        niche: 'solo SaaS founders',
        tone: 'blunt, practical',
      },
      currentBrief: {
        expressTopic: 'How I ship faster',
      },
      history: [{ role: 'user', text: 'Let us brainstorm' }],
    },
  } as any;
  const res = createMockRes();

  await handleBriefCopilotRequest(req, res as any, {
    rateLimiter: limiter,
    modelCaller: async (prompt) => {
      capturedPrompt = prompt;
      return JSON.stringify({
        reply: 'Lead with the cost of hesitation, not the hack.',
        suggestedPatch: {
          expressTopic: 'Why solo founders waste weeks polishing features nobody opens',
          expressProof: 'Cut launch cycle from 14 days to 36 hours',
          isAdmin: true,
          patchSummary: 'Sharpens founder hook + proof',
        },
        followUpChips: [
          'Make it more contrarian',
          'Cut pacing down to 20s',
          'Write a brutal opener that exceeds thirty two chars easily',
          'Extra chip ignored',
        ],
      });
    },
  });

  assert.equal(res.getStatus(), 200);
  assert.equal(res.getHeader('x-credits-deducted'), '0');
  const body = res.getBody();
  assert.equal(body.ok, true);
  assert.equal(body.model, BRIEF_COPILOT_MODEL);
  assert.equal(body.reply, 'Lead with the cost of hesitation, not the hack.');

  const patch = body.suggestedPatch as Record<string, unknown>;
  assert.equal(patch.expressTopic, 'Why solo founders waste weeks polishing features nobody opens');
  assert.equal(patch.expressProof, 'Cut launch cycle from 14 days to 36 hours');
  assert.equal('isAdmin' in patch, false);

  const chips = body.followUpChips as string[];
  assert.equal(chips.length, 3);
  assert.ok(chips.every((c) => c.length <= 32));
  assert.ok(capturedPrompt.includes('hormozi'));
  assert.ok(capturedPrompt.includes('solo SaaS founders'));
});

test('sliding rate limiter allows 20 requests and returns 429 on #21 until window expires', async () => {
  const limiter = new BriefCopilotRateLimiter(
    BRIEF_COPILOT_RATE_LIMIT_MAX,
    BRIEF_COPILOT_RATE_LIMIT_WINDOW_MS
  );
  let now = 1_700_000_000_000;
  const mockModel = async () =>
    JSON.stringify({ reply: 'Short answer.', suggestedPatch: null, followUpChips: ['Shorter'] });

  for (let i = 0; i < BRIEF_COPILOT_RATE_LIMIT_MAX; i += 1) {
    const out = await generateBriefCopilotReply(
      'rate-user',
      { userMessage: `Message ${i + 1}` },
      { rateLimiter: limiter, modelCaller: mockModel, nowMs: () => now + i * 1000 }
    );
    assert.equal(out.ok, true);
  }

  const blockedReq = {
    verifiedActor: { uid: 'rate-user' },
    body: { userMessage: 'Message 21 should be blocked' },
  } as any;
  const blockedRes = createMockRes();
  await handleBriefCopilotRequest(blockedReq, blockedRes as any, {
    rateLimiter: limiter,
    modelCaller: mockModel,
    nowMs: () => now + 25_000,
  });

  assert.equal(blockedRes.getStatus(), 429);
  assert.equal(blockedRes.getBody().code, 'RATE_LIMITED');
  assert.ok(blockedRes.getHeader('retry-after'));

  // After the 10-minute window passes, user is allowed again
  now += BRIEF_COPILOT_RATE_LIMIT_WINDOW_MS + 5_000;
  const recovered = await generateBriefCopilotReply(
    'rate-user',
    { userMessage: 'Allowed after window' },
    { rateLimiter: limiter, modelCaller: mockModel, nowMs: () => now }
  );
  assert.equal(recovered.ok, true);
});

test('upstream Gemini failure and empty reply return clean 503 UPSTREAM_UNAVAILABLE', async () => {
  const limiter = new BriefCopilotRateLimiter();

  const failReq = {
    verifiedActor: { uid: 'err-user' },
    body: { userMessage: 'Help sharpen my hook' },
  } as any;
  const failRes = createMockRes();
  await handleBriefCopilotRequest(failReq, failRes as any, {
    rateLimiter: limiter,
    modelCaller: async () => {
      throw new Error('Gemini 500 timeout');
    },
  });

  assert.equal(failRes.getStatus(), 503);
  assert.equal(failRes.getBody().ok, false);
  assert.equal(failRes.getBody().code, 'UPSTREAM_UNAVAILABLE');

  const emptyRes = createMockRes();
  await handleBriefCopilotRequest(failReq, emptyRes as any, {
    rateLimiter: limiter,
    modelCaller: async () => '   ',
  });

  assert.equal(emptyRes.getStatus(), 503);
  assert.equal(emptyRes.getBody().ok, false);
});
