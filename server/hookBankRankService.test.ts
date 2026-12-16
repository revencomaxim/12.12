import test from 'node:test';
import assert from 'node:assert/strict';
import { VAULT_HOOK_BANK, type VaultHookItem } from '../src/data/vaultHookBank.ts';
import {
  HOOK_BANK_RANK_TIMEOUT_MS,
  formatCompactHookCatalogForPrompt,
  rankHookBankForBrief,
  scoreAndRankHookBankDeterministic,
  validateAndFilterRankedMatches,
} from './hookBankRankService.ts';
import {
  buildCompactHookBankCandidates,
  buildHookBankContextSignature,
  buildHookBankReferenceSummary,
  rankHooksLocallyFallback,
  resolveValidRankedHooks,
} from '../src/utils/hookBankRankUtils.ts';
import {
  deriveHookSelectionMode,
  resolveInitialBriefState,
} from '../src/utils/scriptBriefModalUtils.ts';
import type { CreatorBrainContext } from './creatorBrain.ts';

function makeMockBrainContext(overrides: Partial<CreatorBrainContext['dna']> = {}): CreatorBrainContext {
  return {
    userId: 'user-1',
    profileId: 'prof-1',
    dna: {
      brandName: 'FrameCraft',
      handle: 'framecraft',
      primaryNiche: 'Filmmaking & Video Editing',
      secondaryNiches: ['Color Grading', 'Camera Gear'],
      subNiches: ['Studio Lighting', 'DaVinci Resolve'],
      targetAudience: 'Solo creators shooting talking-head reels',
      coreOffers: 'DaVinci Resolve workflow presets',
      toneOfVoice: 'Direct, punchy, zero-fluff',
      visualVibe: 'Dark desk studio with moody key light',
      gearFormat: 'Sony A7IV + 35mm f/1.8',
      contentOutputLanguage: 'English',
      tabooWords: ['synergy', 'secret sauce'],
      creatorMemoryRules: ['Show concrete timeline proof in first 5 seconds'],
      dislikedFormats: [],
      dislikedStyles: [],
      dislikedArchetypes: [],
      ...overrides,
    },
    patterns: [],
    winnerMemories: [],
    promptBlock: 'ACTIVE CREATOR DNA: Filmmaking & Video Editing',
  } as unknown as CreatorBrainContext;
}

const CUSTOM_HOOK: VaultHookItem = {
  id: 'custom-hook-lighting-01',
  category: VAULT_HOOK_BANK[0].category,
  template: 'Stop cranking your key light to 100% if your talking-head skin tones look plastic.',
  formats: ['talking_head'],
  psychologyTag: 'Lighting Mistake',
  isCustom: true,
};

test('ranks full ~210+ VAULT_HOOK_BANK + custom hooks with minimal reasoning and rich context', async () => {
  assert.ok(VAULT_HOOK_BANK.length >= 200, `Expected >=200 built-in hooks, got ${VAULT_HOOK_BANK.length}`);
  const allHooks: VaultHookItem[] = [CUSTOM_HOOK, ...VAULT_HOOK_BANK];
  const savedIds = new Set<string>([VAULT_HOOK_BANK[0].id, VAULT_HOOK_BANK[15].id]);
  const compactCandidates = buildCompactHookBankCandidates(allHooks, savedIds);

  let capturedPrompt = '';
  let capturedReasoning = '';
  let capturedTimeout = 0;

  const refSummary = buildHookBankReferenceSummary(
    {
      creatorHandle: '@viral_editor',
      title: 'Why your cuts feel slow',
      caption: 'One timeline habit that kills retention in the first 3 seconds.',
    },
    {
      hookMechanic: 'Direct mistake callout with instant visual proof',
      whyItWorked: 'Opens on an unmistakable error and resolves with side-by-side timeline footage',
      beatRhythm: ['0-3s Pattern Break', '3-10s Proof', '10-25s Fix'],
      recommendedDurationSec: 35,
      analysisDepth: 'transcript_only',
      spokenTranscript: 'Stop blasting your key light.',
      hook: {
        openingLine: 'Stop blasting your key light.',
        visualHook: 'Overexposed vs balanced waveform split screen',
        mechanicType: 'Direct mistake callout with instant visual proof',
        firstThreeSecondsAction: 'Toggles key light from 100% down to 45%',
        whyItStopsScroll: 'Immediate visual contrast',
      },
      beatSkeleton: [],
      storytellingAndRetention: {
        techniques: ['Contrast proof'],
        openLoops: ['Show final waveform at end'],
        patternInterrupts: ['Split-screen reveal'],
        pacingRhythm: 'Fast opening, steady teach',
        tonalRegister: 'Direct',
      },
      visualGrammar: {
        framingAndBalance: 'Centered talking head',
        cutRhythm: 'Every 3 seconds',
        onScreenTextUsage: 'Bold 3-word callouts',
        lightingAndEnvironment: 'Moody desk studio',
        audioSfxMusicCues: 'Subtle whoosh on toggle',
      },
      cta: {
        type: 'save',
        wordingPattern: 'Save this lighting checklist for your next shoot',
      },
    }
  );

  const result = await rankHookBankForBrief(
    {
      userId: 'user-1',
      profileId: 'prof-1',
      mode: 'adapt_reference',
      subject: 'Why over-exposing key lights ruins talking-head skin tones',
      videoGoal: 'Attract / Reach',
      personalProof: 'Side-by-side waveform and A7IV footage comparison',
      currentHookDraft: 'Stop blasting your key light',
      shootStyle: 'Talking Head + B-Roll',
      referenceSummary: refSummary,
      hooks: compactCandidates,
      maxResults: 6,
    },
    {
      buildBrainContextFn: async () => makeMockBrainContext(),
      callStructuredAiFn: async ({ prompt, reasoningOverride, timeoutMs }) => {
        capturedPrompt = prompt;
        capturedReasoning = reasoningOverride;
        capturedTimeout = timeoutMs;
        return {
          matches: [
            {
              hookId: CUSTOM_HOOK.id,
              reason: 'Directly targets your key-light over-exposure mistake with immediate visual contrast.',
              fitScore: 98,
            },
            {
              hookId: VAULT_HOOK_BANK[0].id,
              reason: 'Matches the reference mistake-callout pacing for broad creator reach.',
              fitScore: 93,
            },
            {
              hookId: VAULT_HOOK_BANK[40].id,
              reason: 'Front-loads your A7IV waveform proof right in the opening 2 seconds.',
              fitScore: 89,
            },
          ],
        };
      },
    }
  );

  assert.equal(result.ok, true);
  assert.equal(result.usedFallback, false);
  assert.equal(result.hasSubjectContext, true);
  assert.equal(result.evaluatedCount, allHooks.length);
  assert.equal(capturedReasoning, 'low');
  assert.equal(capturedTimeout, HOOK_BANK_RANK_TIMEOUT_MS);

  // Prompt carries Q1-Q3, reference summary, Creator DNA, and pre-filtered compact hook IDs (<= 50)
  assert.ok(capturedPrompt.includes('Why over-exposing key lights ruins talking-head skin tones'));
  assert.ok(capturedPrompt.includes('Attract / Reach'));
  assert.ok(capturedPrompt.includes('Side-by-side waveform and A7IV footage comparison'));
  assert.ok(capturedPrompt.includes('Direct mistake callout with instant visual proof'));
  assert.ok(capturedPrompt.includes('Filmmaking & Video Editing'));
  assert.ok(capturedPrompt.includes(`[${CUSTOM_HOOK.id}]`));
  const promptHookLines = capturedPrompt.match(/^\[[^\]]+\]\s+\(/gm) || [];
  assert.ok(
    promptHookLines.length > 0 && promptHookLines.length <= 50,
    `Expected pre-filtered AI prompt hooks <= 50, got ${promptHookLines.length}`
  );

  assert.equal(result.matches.length, 3);
  assert.equal(result.matches[0].hookId, CUSTOM_HOOK.id);
  assert.equal(result.matches[1].hookId, VAULT_HOOK_BANK[0].id);
  assert.equal(result.matches[2].hookId, VAULT_HOOK_BANK[40].id);
});

test('strictly filters invented/hallucinated hookIds, duplicates, and taboo words on backend and client', async () => {
  const allHooks: VaultHookItem[] = [CUSTOM_HOOK, ...VAULT_HOOK_BANK];
  const compactCandidates = buildCompactHookBankCandidates(allHooks, new Set());
  const validMap = new Map(compactCandidates.map((h) => [h.id, h]));

  const filtered = validateAndFilterRankedMatches(
    [
      { hookId: 'invented-hook-999', reason: 'Hallucinated ID should never render', fitScore: 99 },
      { hookId: VAULT_HOOK_BANK[2].id, reason: 'Pure secret sauce opener for your workflow.', fitScore: 95 },
      { hookId: VAULT_HOOK_BANK[2].id, reason: 'Duplicate valid ID should be deduplicated.', fitScore: 91 },
      { hookId: 'vh-does-not-exist', reason: 'Another fake ID', fitScore: 88 },
      { hookId: CUSTOM_HOOK.id, reason: 'Custom hook tailored to lighting mistakes.', fitScore: 90 },
    ],
    validMap,
    8,
    ['secret sauce']
  );

  assert.equal(filtered.length, 2);
  assert.deepEqual(
    filtered.map((m) => m.hookId),
    [VAULT_HOOK_BANK[2].id, CUSTOM_HOOK.id]
  );
  assert.equal(filtered[0].reason.toLowerCase().includes('secret sauce'), false);

  // Client anti-hallucination guard also strips unknown hookIds and resolves exact VaultHookItem
  const clientResolved = resolveValidRankedHooks(
    [
      { hookId: 'ghost-id-123', reason: 'Ghost' },
      { hookId: VAULT_HOOK_BANK[5].id, reason: 'Matches your proof angle.' },
      { hookId: VAULT_HOOK_BANK[5].id, reason: 'Duplicate' },
    ],
    allHooks
  );
  assert.equal(clientResolved.length, 1);
  assert.equal(clientResolved[0].hook.id, VAULT_HOOK_BANK[5].id);
  assert.equal(clientResolved[0].hook.template, VAULT_HOOK_BANK[5].template);
});

test('gracefully falls back to deterministic real Hook Bank matches on AI timeout/error or 100% invalid IDs', async () => {
  const allHooks: VaultHookItem[] = [CUSTOM_HOOK, ...VAULT_HOOK_BANK];
  const compactCandidates = buildCompactHookBankCandidates(allHooks, new Set([VAULT_HOOK_BANK[1].id]));
  const validIdSet = new Set(allHooks.map((h) => h.id));

  // Case A: AI call throws a timeout error
  const timeoutRes = await rankHookBankForBrief(
    {
      subject: '3-step DaVinci Resolve editing workflow to cut reels in 20 minutes',
      videoGoal: 'Position / Show Expertise',
      personalProof: 'Dropped edit time from 2 hours to 20 minutes',
      hooks: compactCandidates,
      maxResults: 6,
    },
    {
      buildBrainContextFn: async () => makeMockBrainContext(),
      callStructuredAiFn: async () => {
        throw new Error('Request timed out after 20000ms');
      },
    }
  );

  assert.equal(timeoutRes.ok, true);
  assert.equal(timeoutRes.usedFallback, true);
  assert.equal(timeoutRes.matches.length, 6);
  for (const m of timeoutRes.matches) {
    assert.ok(validIdSet.has(m.hookId), `Fallback returned unknown id: ${m.hookId}`);
    assert.ok(m.reason.length > 10, 'Fallback match must include a specific reason');
  }

  // Case B: AI succeeds with JSON but every returned hookId is hallucinated
  const allFakeRes = await rankHookBankForBrief(
    {
      subject: 'Stop making this beginner camera focus mistake',
      videoGoal: 'Attract / Reach',
      hooks: compactCandidates,
      maxResults: 5,
    },
    {
      buildBrainContextFn: async () => makeMockBrainContext(),
      callStructuredAiFn: async () => ({
        matches: [
          { hookId: 'fake-001', reason: 'Fake 1' },
          { hookId: 'fake-002', reason: 'Fake 2' },
        ],
      }),
    }
  );

  assert.equal(allFakeRes.ok, true);
  assert.equal(allFakeRes.usedFallback, true);
  assert.equal(allFakeRes.matches.length, 5);
  assert.ok(allFakeRes.matches.every((m) => validIdSet.has(m.hookId)));

  // Case C: Client-side offline fallback returns valid diverse hooks
  const clientFallback = rankHooksLocallyFallback({
    allHooks,
    savedIds: new Set([VAULT_HOOK_BANK[3].id]),
    briefContext: {
      subject: 'Stop over-lighting your studio',
      videoGoal: 'Attract / Reach',
    },
    primaryNiche: 'Filmmaking',
    maxResults: 6,
  });
  assert.equal(clientFallback.length, 6);
  assert.ok(clientFallback.every((r) => validIdSet.has(r.hook.id) && r.reason.length > 10));
});

test('handles empty Q1-Q3 gracefully by ranking from reference video structure + Creator DNA', async () => {
  const compactCandidates = buildCompactHookBankCandidates(VAULT_HOOK_BANK, new Set());
  let capturedPrompt = '';

  const emptyContextRes = await rankHookBankForBrief(
    {
      subject: '',
      videoGoal: '',
      personalProof: '',
      currentHookDraft: '',
      referenceSummary: {
        hookMechanic: 'Contrarian myth-busting opener',
        whyItWorked: 'Challenges common advice in the first 2 seconds',
        beatRhythm: ['Myth Break', 'Proof', 'Actionable Fix'],
      },
      hooks: compactCandidates,
      maxResults: 5,
    },
    {
      buildBrainContextFn: async () => makeMockBrainContext(),
      callStructuredAiFn: async ({ prompt }) => {
        capturedPrompt = prompt;
        return {
          matches: [
            {
              hookId: VAULT_HOOK_BANK[10].id,
              reason: 'Mirrors the reference contrarian myth-bust structure in your filmmaking voice.',
            },
          ],
        };
      },
    }
  );

  assert.equal(emptyContextRes.ok, true);
  assert.equal(emptyContextRes.hasSubjectContext, false);
  assert.ok(capturedPrompt.includes('Q1–Q3 EMPTY'));
  assert.ok(capturedPrompt.includes('Contrarian myth-busting opener'));
  assert.equal(emptyContextRes.matches.length, 1);
  assert.equal(emptyContextRes.matches[0].hookId, VAULT_HOOK_BANK[10].id);

  // Deterministic scorer also yields specific reference/DNA reasons when Q1-Q3 are empty
  const detEmpty = scoreAndRankHookBankDeterministic({
    hooks: compactCandidates,
    referenceSummary: { hookMechanic: 'Contrarian myth-busting opener' },
    primaryNiche: 'Filmmaking & Video Editing',
    maxResults: 5,
  });
  assert.equal(detEmpty.length, 5);
  assert.ok(detEmpty[0].reason.includes('Contrarian myth-busting opener'));
});

test('compact catalog formatting, context signature change detection, and Q1-Q3 + hookSelectionMode preservation', () => {
  const compact = buildCompactHookBankCandidates([CUSTOM_HOOK, VAULT_HOOK_BANK[0]], new Set([VAULT_HOOK_BANK[0].id]));
  const formatted = formatCompactHookCatalogForPrompt(compact);
  assert.ok(formatted.includes(`[${CUSTOM_HOOK.id}]`));
  assert.ok(formatted.includes('[Custom]'));
  assert.ok(formatted.includes(`[${VAULT_HOOK_BANK[0].id}]`));
  assert.ok(formatted.includes('[Saved]'));

  // Context signature updates when Q1-Q3 change (powering automatic re-ranking & stale banner)
  const sigA = buildHookBankContextSignature({
    briefContext: { subject: 'Topic A', videoGoal: 'Attract / Reach' },
    primaryNiche: 'Filmmaking',
    hookCount: VAULT_HOOK_BANK.length,
  });
  const sigB = buildHookBankContextSignature({
    briefContext: { subject: 'Topic B', videoGoal: 'Position / Show Expertise' },
    primaryNiche: 'Filmmaking',
    hookCount: VAULT_HOOK_BANK.length,
  });
  assert.notEqual(sigA, sigB);

  // Selecting a Hook Bank hook sets hookSelectionMode = 'hook_bank' while preserving Q1-Q3 & dynamic answers
  const withHookBank = resolveInitialBriefState({
    mode: 'adapt_reference',
    initialBrief: {
      answers: {
        subject: 'Lighting mistake on Sony A7IV',
        video_goal: 'Attract / Reach',
        personal_proof: 'Live waveform comparison',
        hook_angle: CUSTOM_HOOK.template,
      },
      dynamicAnswers: {
        extra_q1: 'Shot in a 10x10 bedroom studio',
      },
      hookSelectionMode: 'hook_bank',
      selectedHookBankItem: {
        id: CUSTOM_HOOK.id,
        text: CUSTOM_HOOK.template,
        category: CUSTOM_HOOK.category,
        psychologyTag: CUSTOM_HOOK.psychologyTag,
      },
    },
  });
  assert.equal(withHookBank.hookSelectionMode, 'hook_bank');
  assert.equal(withHookBank.answers.subject, 'Lighting mistake on Sony A7IV');
  assert.equal(withHookBank.answers.video_goal, 'Attract / Reach');
  assert.equal(withHookBank.answers.personal_proof, 'Live waveform comparison');
  assert.equal(withHookBank.dynamicAnswers.extra_q1, 'Shot in a 10x10 bedroom studio');

  // Clicking "Use Reference Video Hook" resets mode to reference_default cleanly
  const backToReference = deriveHookSelectionMode({
    hookAngleText: '',
    explicitMode: 'reference_default',
    selectedHookBankItem: null,
  });
  assert.equal(backToReference, 'reference_default');
});

test('pre-filters 260 hooks down to <= 60 high-signal candidates before Vertex AI and surfaces fallbackReason/warning on error', async () => {
  const manyHooks = Array.from({ length: 260 }, (_, idx) => ({
    id: `vh-bulk-${String(idx + 1).padStart(3, '0')}`,
    text:
      idx === 17
        ? 'Stop ruining your cinematic iPhone lighting setups with this one mistake'
        : `Creator hook template #${idx + 1} for short-form retention and storytelling`,
    category: idx % 2 === 0 ? 'Contrarian' : 'Story',
    psychologyTag: 'Curiosity',
    isCustom: idx === 17,
    isSaved: idx % 5 === 0,
  }));

  let promptIdCount = 0;
  const rankedRes = await rankHookBankForBrief(
    {
      subject: 'Cinematic iPhone lighting setups without expensive softboxes',
      videoGoal: 'Attract / Reach',
      hooks: manyHooks,
      maxResults: 6,
    },
    {
      buildBrainContextFn: async () => makeMockBrainContext(),
      callStructuredAiFn: async ({ prompt, reasoningOverride }) => {
        assert.equal(reasoningOverride, 'low');
        const matches = prompt.match(/\[vh-bulk-\d+\]/g) || [];
        promptIdCount = matches.length;
        return {
          matches: [
            {
              hookId: 'vh-bulk-018',
              reason: 'Directly frames the iPhone lighting setup mistake in line 1.',
              fitScore: 97,
            },
          ],
        };
      },
    }
  );

  assert.equal(rankedRes.ok, true);
  assert.equal(rankedRes.usedFallback, false);
  assert.equal(rankedRes.evaluatedCount, 260);
  assert.ok(
    (rankedRes.promptCandidateCount ?? 999) <= 60,
    `Expected <= 60 pre-filtered candidates, got ${rankedRes.promptCandidateCount}`
  );
  assert.ok(promptIdCount <= 60, `Expected <= 60 hooks in AI prompt, got ${promptIdCount}`);

  // When AI throws, fallbackReason & warning are surfaced explicitly
  const errRes = await rankHookBankForBrief(
    {
      subject: 'Cinematic iPhone lighting setups',
      hooks: manyHooks,
      maxResults: 5,
    },
    {
      buildBrainContextFn: async () => makeMockBrainContext(),
      callStructuredAiFn: async () => {
        throw new Error('Vertex AI 503 overloaded');
      },
    }
  );

  assert.equal(errRes.ok, true);
  assert.equal(errRes.usedFallback, true);
  assert.ok(errRes.fallbackReason && errRes.fallbackReason.includes('Vertex AI 503'));
  assert.ok(errRes.warning && errRes.warning.includes('Vertex AI 503'));
});
