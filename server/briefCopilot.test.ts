import assert from 'node:assert/strict';
import test from 'node:test';
import {
  BRIEF_COPILOT_MAX_CHIP_CHARS,
  BRIEF_COPILOT_MAX_FOLLOWUP_CHIPS,
  BRIEF_COPILOT_MAX_HISTORY_TURNS,
  BRIEF_COPILOT_MAX_OUTPUT_TOKENS,
  BRIEF_COPILOT_MODEL,
  BRIEF_COPILOT_RATE_LIMIT_MAX,
  BRIEF_COPILOT_RATE_LIMIT_WINDOW_MS,
  BRIEF_COPILOT_TASK,
  BriefCopilotRateLimiter,
  generateBriefCopilotReply,
  handleBriefCopilotRequest,
  parseBriefCopilotRequest,
  parseBriefCopilotResponse,
  sanitizeBriefSuggestedPatch,
  sanitizeFollowUpChips,
} from './briefCopilotService.ts';
import { resolveMaxOutputTokensForTask } from '../src/services/aiRouter.ts';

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

test('brief-copilot task budget is >= 2048 tokens on both lean and vertex_power profiles', () => {
  assert.ok(BRIEF_COPILOT_MAX_OUTPUT_TOKENS >= 2048);
  assert.ok(resolveMaxOutputTokensForTask(BRIEF_COPILOT_TASK, 'lean') >= 2048);
  assert.ok(resolveMaxOutputTokensForTask(BRIEF_COPILOT_TASK, 'vertex_power') >= 2048);
});

test('handleBriefCopilotRequest parses 5-idea structured response with zero JSON syntax leakage', async () => {
  const limiter = new BriefCopilotRateLimiter(20, BRIEF_COPILOT_RATE_LIMIT_WINDOW_MS);
  let capturedPrompt = '';
  let capturedSystem = '';

  const req = {
    verifiedActor: { uid: 'filmmaker-1', kind: 'user' },
    body: {
      userMessage: 'i want 5 video ideas from my niche that will fit with this type of script format',
      mode: 'express',
      profileId: 'prof-film',
      creatorDna: {
        primaryNiche: 'Cinematic Filmmaking',
        secondaryNiches: ['Visual Storytelling', 'Travel Videography'],
        audience: 'Indie creators filming on mirrorless cameras',
        tone: 'Direct, raw, tactical',
      },
      sourceReel: {
        shortcode: 'GYM_REEL_99',
        creatorHandle: 'gym_persistence',
        caption: 'Day 1 vs Day 100 persistence mindset',
        views: 910000,
        outlierScore: 5.2,
        durationSeconds: 36,
      },
    },
  } as any;
  const res = createMockRes();

  await handleBriefCopilotRequest(req, res as any, {
    rateLimiter: limiter,
    loadBrainContextFn: async () => null,
    loadCachedReelFn: async (sc) => {
      assert.equal(sc, 'GYM_REEL_99');
      return {
        transcript: 'Most people quit on day four when nothing looks cinematic yet.',
        hook: 'Most people quit on day four.',
        storyStructure: 'Contrast opener -> 3 proof cuts -> persistence payoff',
      };
    },
    modelCaller: async (prompt, system) => {
      capturedPrompt = prompt;
      capturedSystem = system;
      return JSON.stringify({
        reply: 'Here are 5 filmmaking angles mapped to that persistence structure — pick one to fill your brief.',
        ideaOptions: [
          {
            title: '30 Days Shooting 1-Light Cinema',
            topic: 'How forcing a single tungsten key light for 30 days fixed my framing',
            proofPrompt: 'Show Day 1 flat footage vs Day 30 contrast frame',
            whyItFits: 'Mirrors the Day 1 vs Day 100 visual contrast opener',
          },
          {
            title: 'Why Travel Reels Feel Empty',
            topic: 'Stop filming 40 random travel clips—shoot 3 story beats instead',
            proofPrompt: 'Compare an old 20-clip montage against a 3-beat sequence',
            whyItFits: 'Uses the same contrarian pattern interrupt at second 2',
          },
          {
            title: 'The 5AM Solo Shoot Rule',
            topic: 'Why waking up 90 minutes before sunrise beats a $4,000 lens',
            proofPrompt: 'Show natural blue-hour light on an entry-level lens',
            whyItFits: 'Pairs persistence proof with immediate visual payoff',
          },
          {
            title: 'Cutting 4 Hours of Color Grading',
            topic: 'My 3-node darkroom color pipeline that stays consistent in any city',
            proofPrompt: 'Split-screen log footage to finished grade in 10 seconds',
            whyItFits: 'Fast beat pacing matches the 36s reference duration',
          },
          {
            title: 'Sound Design Before Cuts',
            topic: 'Why I lay down ambient room tone before cutting a single frame',
            proofPrompt: 'Play the same 6-second shot muted vs with layered room tone',
            whyItFits: 'High-retention mid-reel sensory turn',
          },
        ],
        suggestedPatch: null,
        followUpChips: ['Fill brief with idea #2', 'Tighten to 20s', 'Add a comment CTA'],
      });
    },
  });

  assert.equal(res.getStatus(), 200);
  const body = res.getBody();
  assert.equal(body.ok, true);
  assert.equal(body.groundedNiche, 'Cinematic Filmmaking');
  assert.equal(body.hasReelTranscript, true);
  const reply = String(body.reply);
  assert.equal(reply.includes('{'), false);
  assert.equal(reply.includes('"reply"'), false);

  const ideas = body.ideaOptions as Array<{ title: string; topic: string }>;
  assert.equal(ideas.length, 5);
  assert.equal(ideas[1]?.title, 'Why Travel Reels Feel Empty');

  // Verify cached DB transcript & active Creator DNA niche lock were injected into prompt
  assert.ok(capturedPrompt.includes('Cinematic Filmmaking'));
  assert.ok(capturedPrompt.includes('Visual Storytelling'));
  assert.ok(capturedPrompt.includes('Most people quit on day four when nothing looks cinematic yet.'));
  assert.ok(capturedSystem.includes('ACTIVE CREATOR DNA NICHE IS LAW'));
  assert.ok(capturedSystem.includes('Express Adapt'));
});

test('truncated mid-sentence JSON from LLM recovers clean prose and NEVER leaks raw JSON syntax', async () => {
  const limiter = new BriefCopilotRateLimiter(20, BRIEF_COPILOT_RATE_LIMIT_WINDOW_MS);
  const brokenTruncated =
    '{\n  "reply": "Here are five ways to adapt that persistence hook for your cinematic filmmaking channel without sounding cliché';

  const parsedDirect = parseBriefCopilotResponse(brokenTruncated, 'express');
  assert.equal(parsedDirect.recoveredFromTruncatedJson, true);
  assert.equal(
    parsedDirect.reply,
    'Here are five ways to adapt that persistence hook for your cinematic filmmaking channel without sounding cliché'
  );
  assert.equal(parsedDirect.reply.includes('{'), false);
  assert.equal(parsedDirect.reply.includes('"reply"'), false);

  const req = {
    verifiedActor: { uid: 'trunc-user', kind: 'user' },
    body: {
      userMessage: 'Give me 5 video ideas',
      mode: 'express',
      creatorDna: { primaryNiche: 'Cinematic Filmmaking' },
    },
  } as any;
  const res = createMockRes();
  await handleBriefCopilotRequest(req, res as any, {
    rateLimiter: limiter,
    loadBrainContextFn: async () => null,
    modelCaller: async () => brokenTruncated,
  });

  assert.equal(res.getStatus(), 200);
  const body = res.getBody();
  assert.equal(String(body.reply).includes('{'), false);
  assert.equal(String(body.reply).includes('"reply"'), false);
  assert.ok(String(body.reply).includes('cinematic filmmaking'));
});

test('markdown-fenced JSON and partial ideaOptions array recover cleanly', () => {
  const fenced = [
    '```json',
    '{',
    '  "reply": "Two sharp filmmaking angles ready to shoot.",',
    '  "ideaOptions": [',
    '    { "title": "1-Light Framing", "topic": "Why one side light beats three softboxes" },',
    '    { "title": "Cut Half Your B-Roll", "topic": "Drop every transition that hides weak pacing" }',
    '  ],',
    '  "briefPatch": { "format": "B-Roll + Voiceover", "duration": "45s", "cta": "Spark Discussion" },',
    '  "suggestedFollowUps": ["Make hook sharper", "Swap to 20s"]',
    '}',
    '```',
  ].join('\n');

  const out = parseBriefCopilotResponse(fenced, 'express');
  assert.equal(out.reply, 'Two sharp filmmaking angles ready to shoot.');
  assert.equal(out.ideaOptions.length, 2);
  assert.equal(out.suggestedPatch?.expressDeliveryFormat, 'B-Roll + Voiceover');
  assert.equal(out.suggestedPatch?.targetDurationSec, 45);
  assert.equal(out.suggestedPatch?.expressVideoGoal, 'Spark Discussion');
  assert.deepEqual(out.followUpChips, ['Make hook sharper', 'Swap to 20s']);

  // Partial array where 3rd idea is cut off mid-object
  const partialArray =
    '{"reply":"Three angles for your lens kit.","ideaOptions":[{"title":"Idea 1","topic":"Topic 1"},{"title":"Idea 2","topic":"Topic 2"},{"title":"Idea 3","topic":"Cut off mid';
  const recovered = parseBriefCopilotResponse(partialArray, 'express');
  assert.equal(recovered.recoveredFromTruncatedJson, true);
  assert.equal(recovered.reply, 'Three angles for your lens kit.');
  assert.equal(recovered.ideaOptions.length, 2);
  assert.equal(recovered.ideaOptions[0]?.topic, 'Topic 1');
  assert.equal(recovered.ideaOptions[1]?.topic, 'Topic 2');
});
