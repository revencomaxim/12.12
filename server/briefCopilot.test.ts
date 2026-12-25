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
  COPILOT_PLAYBOOK_RULES,
  buildCopilotPlaybookPromptBlock,
  enforceCopilotIntentGuards,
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

test('30-rule playbook contains all 30 unique IDs (1..30) and renders every rule into the system prompt block', async () => {
  assert.equal(COPILOT_PLAYBOOK_RULES.length, 30);
  const ids = COPILOT_PLAYBOOK_RULES.map((r) => r.id);
  assert.deepEqual(
    ids,
    Array.from({ length: 30 }, (_, idx) => idx + 1)
  );

  const block = buildCopilotPlaybookPromptBlock();
  for (let i = 1; i <= 30; i += 1) {
    assert.ok(block.includes(`\n${i}. `), `Missing rule #${i} in playbook prompt block`);
  }

  // Confirm system instruction sent to modelCaller embeds the 30-rule playbook
  let capturedSystem = '';
  const limiter = new BriefCopilotRateLimiter(20, BRIEF_COPILOT_RATE_LIMIT_WINDOW_MS);
  await generateBriefCopilotReply(
    'playbook-user',
    { userMessage: 'What does proprietary mean in this context?', mode: 'express' },
    {
      rateLimiter: limiter,
      loadBrainContextFn: async () => null,
      modelCaller: async (_prompt, sys) => {
        capturedSystem = sys;
        return JSON.stringify({
          intentMode: 'clarification_or_qa',
          reply: 'In this context, proprietary means your own signature process or framework.',
          ideaOptions: [],
          suggestedPatch: null,
          followUpChips: ['Give me 5 ideas'],
        });
      },
    }
  );
  assert.ok(capturedSystem.includes('30-SCENARIO CREATIVE DIRECTOR PLAYBOOK'));
  assert.ok(capturedSystem.includes('30. Bad Format Fit, Verbatim Copy, or Full-Script Request Inside Sidebar'));
});

test('Rule #1 & #5 deterministic guard strips leaked ideaOptions and briefPatch on vocabulary Q&A and acknowledgments', async () => {
  const limiter = new BriefCopilotRateLimiter(20, BRIEF_COPILOT_RATE_LIMIT_WINDOW_MS);

  // Rule #1: Vocabulary question where a naughty mock LLM attempts to leak idea cards + patch
  const vocabRes = await generateBriefCopilotReply(
    'guard-user-1',
    { userMessage: 'What proprietary means in this context?', mode: 'express' },
    {
      rateLimiter: limiter,
      loadBrainContextFn: async () => null,
      modelCaller: async () =>
        JSON.stringify({
          intentMode: 'video_ideas',
          reply: 'Proprietary here means a repeatable workflow or technique that belongs to your brand.',
          ideaOptions: [
            { title: 'Leaked Card 1', topic: 'Should never appear' },
            { title: 'Leaked Card 2', topic: 'Should never appear either' },
          ],
          suggestedPatch: {
            expressTopic: 'Accidental overwrite',
            patchSummary: 'Unwanted patch',
          },
          followUpChips: ['Give me 5 ideas'],
        }),
    }
  );
  assert.equal(vocabRes.intentMode, 'clarification_or_qa');
  assert.deepEqual(vocabRes.ideaOptions, []);
  assert.equal(vocabRes.suggestedPatch, null);
  assert.equal(vocabRes.briefPatch, undefined);
  assert.ok(vocabRes.reply.includes('Proprietary'));

  // Rule #5: Simple acknowledgment right after an idea turn -> zero leftover cards or patches
  const ackRes = await generateBriefCopilotReply(
    'guard-user-1',
    {
      userMessage: 'Okay got it, thanks',
      mode: 'express',
      history: [
        { role: 'user', text: 'Give me 5 ideas' },
        { role: 'assistant', text: 'Here are 5 ideas.' },
      ],
    },
    {
      rateLimiter: limiter,
      loadBrainContextFn: async () => null,
      modelCaller: async () =>
        JSON.stringify({
          intentMode: 'video_ideas',
          reply: 'Anytime — pick whichever angle feels sharpest and we can tighten the brief.',
          ideaOptions: [{ title: 'Stale Card', topic: 'Leftover from prior turn' }],
          suggestedPatch: { expressTopic: 'Stale overwrite' },
          followUpChips: ['Tighten hook'],
        }),
    }
  );
  assert.equal(ackRes.intentMode, 'clarification_or_qa');
  assert.deepEqual(ackRes.ideaOptions, []);
  assert.equal(ackRes.suggestedPatch, null);
  assert.equal(ackRes.briefPatch, undefined);
});

test('Rule #6 preserves all 5 video_ideas while Rule #8 forces framework_parts with 0 ideaOptions and 1 additive topic patch', () => {
  const fiveIdeas = Array.from({ length: 5 }, (_, idx) => ({
    title: `Film Idea ${idx + 1}`,
    topic: `Cinematic filmmaking angle #${idx + 1}`,
    proofPrompt: `Show clip #${idx + 1}`,
  }));

  // Rule #6: Whole video ideas -> preserve all 5 cards
  const ideasGuarded = enforceCopilotIntentGuards(
    {
      intentMode: 'video_ideas',
      reply: 'Here are 5 niche ideas matching this format.',
      ideaOptions: fiveIdeas,
      suggestedPatch: null,
      followUpChips: ['Sharpen #1'],
    },
    'Give me 5 video ideas in my niche for this format',
    {}
  );
  assert.equal(ideasGuarded.intentMode, 'video_ideas');
  assert.equal(ideasGuarded.ideaOptions.length, 5);

  // Rule #8: Acronym letters inside 1 video -> strip ideaOptions, keep ONE additive briefPatch.topic
  const frameworkGuarded = enforceCopilotIntentGuards(
    {
      intentMode: 'video_ideas',
      reply: 'V - Vignette light, I - Intent, S - Shadow ratio, U - Undertone, A - Angle, L - Lens.',
      ideaOptions: [
        { title: 'V is for Vignette', topic: 'Vignette' },
        { title: 'I is for Intent', topic: 'Intent' },
      ],
      suggestedPatch: {
        expressTopic: 'How the V-I-S-U-A-L 6-step lighting framework fixes flat travel footage',
        patchSummary: 'Adds V-I-S-U-A-L framework to topic',
      },
      followUpChips: ['Change U letter'],
    },
    'okay i like idea 1. now give me 6 concepts that fit into the VISUAL word starting with each letter',
    { expressTopic: 'My signature lighting workflow' }
  );
  assert.equal(frameworkGuarded.intentMode, 'framework_parts');
  assert.deepEqual(frameworkGuarded.ideaOptions, []);
  assert.ok(frameworkGuarded.suggestedPatch?.expressTopic?.includes('V-I-S-U-A-L'));
  assert.ok(frameworkGuarded.briefPatch?.expressTopic?.includes('V-I-S-U-A-L'));
});

test('Rule #10 & #11 block ideaOptions and topic overwrites on Hook/CTA requests, and Rule #19 strips meta-instruction proof', () => {
  // Rule #10: Hooks request -> blocks topic overwrite, keeps hook_angle
  const hooksGuarded = enforceCopilotIntentGuards(
    {
      intentMode: 'hooks_or_ctas',
      reply: 'Here are 5 sharper spoken hooks.',
      ideaOptions: [{ title: 'Should strip', topic: 'Bad card' }],
      suggestedPatch: {
        expressTopic: 'Do not overwrite topic!',
        subject: 'Do not overwrite subject!',
        hook_angle: 'Stop buying five lights before you master one.',
      },
      followUpChips: ['Shorter hook'],
    },
    'Give me 5 stronger hooks for this video',
    { expressTopic: 'One-light darkroom setup' }
  );
  assert.equal(hooksGuarded.intentMode, 'hooks_or_ctas');
  assert.deepEqual(hooksGuarded.ideaOptions, []);
  assert.equal(hooksGuarded.suggestedPatch?.expressTopic, undefined);
  assert.equal(hooksGuarded.suggestedPatch?.subject, undefined);
  assert.equal(hooksGuarded.suggestedPatch?.hook_angle, 'Stop buying five lights before you master one.');

  // Rule #11: CTAs request -> blocks topic overwrite, keeps CTA goal
  const ctasGuarded = enforceCopilotIntentGuards(
    {
      intentMode: 'hooks_or_ctas',
      reply: 'Here are 3 save/comment CTAs.',
      ideaOptions: [{ title: 'Should strip', topic: 'Bad card' }],
      suggestedPatch: {
        expressTopic: 'Do not overwrite topic!',
        expressVideoGoal: 'Spark Discussion',
      },
      followUpChips: ['More direct CTA'],
    },
    'Give me 3 CTAs that drive saves or comments',
    { expressTopic: 'One-light darkroom setup' }
  );
  assert.equal(ctasGuarded.intentMode, 'hooks_or_ctas');
  assert.deepEqual(ctasGuarded.ideaOptions, []);
  assert.equal(ctasGuarded.suggestedPatch?.expressTopic, undefined);
  assert.equal(ctasGuarded.suggestedPatch?.expressVideoGoal, 'Spark Discussion');

  // Rule #19: Meta-instruction proof stripped cleanly (and if only proof was in patch, patch becomes null)
  const metaProofGuarded = enforceCopilotIntentGuards(
    {
      intentMode: 'brief_edit',
      reply: 'Tightened your brief angle.',
      ideaOptions: [],
      suggestedPatch: {
        expressTopic: 'One-light travel framing in 35s',
        expressProof: 'Mention how you filmed 12 cities using only one portable LED panel',
        personal_proof: 'Share a clip showing your raw log footage vs final grade',
      },
      followUpChips: ['Cut to 20s'],
    },
    'Make it punchier and tighten the angle',
    {}
  );
  assert.equal(metaProofGuarded.suggestedPatch?.expressTopic, 'One-light travel framing in 35s');
  assert.equal(metaProofGuarded.suggestedPatch?.expressProof, undefined);
  assert.equal(metaProofGuarded.suggestedPatch?.personal_proof, undefined);

  // If ONLY a meta-instruction proof was in the patch -> patch collapses cleanly to null / undefined
  const proofOnlyGuarded = enforceCopilotIntentGuards(
    {
      intentMode: 'brief_edit',
      reply: 'Try showing a side-by-side clip from your last shoot.',
      ideaOptions: [],
      suggestedPatch: {
        expressProof: 'Mention how your retention jumped after switching lenses',
      },
      followUpChips: ['Use experiment proof'],
    },
    'What proof should I use?',
    {}
  );
  assert.equal(proofOnlyGuarded.suggestedPatch, null);
  assert.equal(proofOnlyGuarded.briefPatch, undefined);
});

test('briefPatch.keyPoints parses cleanly, switches Music + SFX Only to Short Voiceover on spoken talking-points requests, and survives into script & shot-list prompts', async () => {
  const { buildScriptGenerationPrompt } = await import('./scriptBriefService.ts');
  const { buildCinematicShotListPrompt } = await import('./formatAdaptRegistry.ts');

  const limiter = new BriefCopilotRateLimiter(10, 60_000);
  let capturedPrompt = '';

  const res = await generateBriefCopilotReply(
    'video-core-user-1',
    {
      userMessage: 'give me some details what to talk on this idea during the script. actually useful stuff',
      mode: 'express',
      modalMode: 'build_shot_list',
      audioStyle: 'music_sfx',
      currentBrief: {
        expressTopic: 'How to film travel without tourist B-roll',
        expressVideoGoal: 'Match Reel CTA',
        audioStyle: 'music_sfx',
      },
    },
    {
      rateLimiter: limiter,
      loadBrainContextFn: async () => null,
      modelCaller: async (prompt) => {
        capturedPrompt = prompt;
        return JSON.stringify({
          intentMode: 'framework_parts',
          reply:
            'Since you want spoken talking points, switching Audio Style to Short Voiceover unlocks narration over your shots. Cover Tourist mindset, the One Thread rule, and Context vs. Content.',
          ideaOptions: [],
          suggestedPatch: {
            expressTopic: 'Stop filming tourist travel B-roll: follow one story thread instead',
            keyPoints: [
              'Problem: Tourist mindset — filming everything leaves no story',
              'Rule 1 (One Thread): Follow one narrative like a morning coffee hunt and cut unrelated shots',
              'Rule 2 (Context vs. Content): Wide landmark = context; interacting with the place = content',
            ],
            keyPointsMode: 'append',
            expressVideoGoal: 'match_reference_cta',
            video_goal: 'match_reference_cta',
            patchSummary: 'Updates topic + goal + goal',
          },
          followUpChips: ['Tighten Rule 1'],
        });
      },
    }
  );

  assert.ok(capturedPrompt.includes('MODAL MODE: build_shot_list'));
  assert.ok(capturedPrompt.includes('Music + SFX Only (music_sfx)'));
  assert.equal(res.intentMode, 'framework_parts');
  assert.deepEqual(res.ideaOptions, []);
  assert.equal(res.suggestedPatch?.keyPoints?.length, 3);
  assert.equal(res.suggestedPatch?.keyPointsMode, 'append');
  assert.equal(
    res.suggestedPatch?.audioStyle,
    'short_vo',
    'Spoken talking-points request while on music_sfx must automatically switch audioStyle to short_vo'
  );
  assert.equal(
    res.suggestedPatch?.expressVideoGoal,
    'Match Reel CTA',
    'Raw match_reference_cta must be normalized to Match Reel CTA'
  );
  assert.equal(
    res.suggestedPatch?.video_goal,
    undefined,
    'Duplicate aliased video_goal must be deduplicated in express mode'
  );
  assert.ok(
    !String(res.suggestedPatch?.patchSummary || '').includes('goal + goal'),
    `patchSummary must never leak duplicate goal + goal: ${res.suggestedPatch?.patchSummary}`
  );

  // Verify keyPoints survive into BOTH spoken script generation AND cinematic shot-list prompts
  const keyPoints = res.suggestedPatch!.keyPoints!;
  const { buildBrainContext } = await import('./creatorBrain.ts');
  const minimalBrain = await buildBrainContext({
    userId: 'video-core-user-1',
    profileId: 'default',
    taskType: 'script_studio',
    creatorDna: {
      primaryNiche: 'Travel Filmmaking',
      toneOfVoice: 'Direct, grounded',
      gearFormat: 'Sony FX3 + 35mm',
      contentOutputLanguage: 'English',
    },
  });

  const spokenPrompt = buildScriptGenerationPrompt({
    brainCtx: minimalBrain,
    mode: 'from_scratch',
    answers: { subject: 'How to film travel without tourist B-roll' },
    hookResolution: {
      mode: 'reference_default',
      selectedHookText: '',
      promptInstruction: '',
    },
    targetDurationSec: 45,
    shootStyle: 'Talking Head + B-Roll',
    keyPoints,
  });
  assert.ok(spokenPrompt.includes('VIDEO CORE / MANDATORY KEY POINTS'));
  assert.ok(spokenPrompt.includes('Rule 1 (One Thread)'));
  assert.ok(spokenPrompt.includes('Context vs. Content'));

  const shotListPrompt = buildCinematicShotListPrompt({
    brainCtx: minimalBrain,
    sceneSubjectLocation: 'Lisbon morning coffee run',
    audioMode: 'short_vo',
    shootStyle: 'Handheld Cinematic',
    targetDurationSec: 35,
    keyPoints,
  });
  assert.ok(shotListPrompt.includes('VIDEO CORE / MANDATORY KEY POINTS'));
  assert.ok(shotListPrompt.includes('Rule 1 (One Thread)'));
  assert.ok(shotListPrompt.includes('Context vs. Content'));
});

test('P0 Bug A & C: kitchen practical proof remix recovers structured suggestedPatch and swaps away from Screen Recording', async () => {
  const limiter = new BriefCopilotRateLimiter(10, 60_000);
  let capturedPrompt = '';

  const res = await generateBriefCopilotReply(
    'kitchen-remix-user',
    {
      userMessage:
        'okay so i want to remix this video, almos the exact order, ill be in the kitchen filming this as a proof.',
      mode: 'express',
      modalMode: 'adapt_script',
      adaptFormatId: 'tutorial_breakdown',
      formatModeValue: 'step_by_step_vo',
      sourceReel: {
        creatorHandle: 'blake.ridder',
        title: '3-step lighting setup tutorial',
        caption: 'How to set up moody key light in 30 seconds',
        videoFormat: 'tutorial_breakdown',
      },
      currentBrief: {
        expressDeliveryFormat: 'Screen Recording + Zoom Callouts',
        tutorialMode: 'step_by_step_vo',
      },
    },
    {
      rateLimiter: limiter,
      loadBrainContextFn: async () => null,
      modelCaller: async (prompt) => {
        capturedPrompt = prompt;
        // Simulate the exact failure mode where the model claims it updated the brief
        // but erroneously omitted `suggestedPatch`!
        return JSON.stringify({
          intentMode: 'brief_edit',
          reply:
            'I have updated the brief to reflect this setup. We will swap the screen recording for practical kitchen shots in the exact beat order.',
          ideaOptions: [],
          suggestedPatch: null,
          followUpChips: ['Adapt Script (5 cr)', 'Tighten the opener'],
        });
      },
    }
  );

  assert.ok(capturedPrompt.includes('ADAPT FORMAT: tutorial_breakdown'));
  assert.ok(capturedPrompt.includes('Build Tutorial (5 cr)'));
  assert.equal(res.intentMode, 'brief_edit');
  assert.ok(res.suggestedPatch, 'Must recover a non-empty structured suggestedPatch');
  assert.ok(
    typeof res.suggestedPatch.expressTopic === 'string' && res.suggestedPatch.expressTopic.length >= 10,
    'Recovered patch must populate expressTopic so Express submit button unlocks'
  );
  assert.ok(
    typeof res.suggestedPatch.expressProof === 'string' && res.suggestedPatch.expressProof.length >= 5,
    'Recovered patch must populate expressProof grounded in user stated kitchen proof'
  );
  assert.notEqual(
    res.suggestedPatch.expressDeliveryFormat,
    'Screen Recording + Zoom Callouts',
    'Recovered patch must swap delivery away from Screen Recording + Zoom Callouts'
  );
  assert.equal(res.suggestedPatch.expressDeliveryFormat, 'On-Camera Walkthrough + Cutaways');
  assert.equal(res.suggestedPatch.tutorialMode, 'camera_demo');
});

test('P0 Bug C: backend NEVER returns a reply claiming the brief was updated when suggestedPatch is null (across locales)', () => {
  const enGuarded = enforceCopilotIntentGuards(
    {
      intentMode: 'clarification_or_qa',
      reply:
        'I have updated the brief to reflect this setup. Use the button below when ready.',
      ideaOptions: [],
      suggestedPatch: null,
      followUpChips: [],
    },
    'What does retention mean in this context?',
    {},
    { uiLanguage: 'en' }
  );
  assert.equal(enGuarded.suggestedPatch, null);
  assert.equal(
    /updated\s+the\s+brief/i.test(enGuarded.reply),
    false,
    `Must strip false brief-update claim when suggestedPatch is null, got: "${enGuarded.reply}"`
  );

  const roGuarded = enforceCopilotIntentGuards(
    {
      intentMode: 'clarification_or_qa',
      reply: 'Am actualizat brief-ul cu noile detalii.',
      ideaOptions: [],
      suggestedPatch: null,
      followUpChips: [],
    },
    'Ce inseamna hook?',
    {},
    { uiLanguage: 'ro' }
  );
  assert.equal(roGuarded.suggestedPatch, null);
  assert.equal(/am\s+actualizat\s+brief/i.test(roGuarded.reply), false);

  const ruGuarded = enforceCopilotIntentGuards(
    {
      intentMode: 'clarification_or_qa',
      reply: 'Я обновил бриф под ваш формат.',
      ideaOptions: [],
      suggestedPatch: null,
      followUpChips: [],
    },
    'Что означает удержание?',
    {},
    { uiLanguage: 'ru' }
  );
  assert.equal(ruGuarded.suggestedPatch, null);
  assert.equal(/обновил\s+бриф/i.test(ruGuarded.reply), false);

  // Literal CTA button click sent as userMessage must stay clarification_or_qa with null patch & no false update claim
  const ctaLoopGuarded = enforceCopilotIntentGuards(
    {
      intentMode: 'brief_edit',
      reply: 'I have updated the brief. Click Adapt Script (5 cr) to generate.',
      ideaOptions: [],
      suggestedPatch: null,
      followUpChips: [],
    },
    'Adapt Script (5 cr)',
    {},
    { uiLanguage: 'en' }
  );
  assert.equal(ctaLoopGuarded.intentMode, 'clarification_or_qa');
  assert.equal(ctaLoopGuarded.suggestedPatch, null);
  assert.equal(/updated\s+the\s+brief/i.test(ctaLoopGuarded.reply), false);
});
