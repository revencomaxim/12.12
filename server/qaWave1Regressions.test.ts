import assert from 'node:assert/strict';
import test from 'node:test';

import {
  normalizeExpressModeAndDeliveryState,
  stripUnresolvedBriefPlaceholders,
  sanitizeBriefGoalField,
  stripTruncatedProductionInstructionSuffix,
  hasBriefUpdateClaimText,
  stripFalseBriefUpdateClaimText,
  isBriefCopilotGenerateActionChip,
  toTypedCopilotActionChip,
  dispatchCopilotFollowUpChipClick,
} from '../src/utils/briefCopilotUtils.ts';
import {
  COPILOT_PLAYBOOK_RULES,
  enforceCopilotIntentGuards,
} from './briefCopilotPlaybook.ts';
import {
  extractTypedScriptFromAssistantText,
  convertTypedAgentScriptToBlueprint,
  validateStructuredScriptImport,
  applySurgicalBeatPatchToScript,
  sanitizeSpokenLineForTeleprompter,
  isExplicitHookOnlyRequest,
  classifyAgentTurnReasoning,
} from '../src/utils/agentScriptPipelineUtils.ts';
import {
  analyzeScriptPacing,
  computeBeatPaceCategory,
  computeScriptTotalDurationSeconds,
  createBlankBlueprint,
} from '../src/utils/scriptUtils.ts';
import { buildActiveProjectCopilotContext } from '../src/utils/todayHqUtils.ts';
import { extractDraftableScriptFromReply } from '../src/utils/agentWriteGuard.ts';
import { shouldShowCopilotReplyActions } from '../src/utils/copilotDiscoveryUtils.ts';
import { detectDurablePreferenceProposals } from './brainPreferences.ts';
import {
  MAX_DYNAMIC_PLAYBOOK_CHARS,
  YOUTUMAX_PRODUCT_MAP_PROMPT,
  detectUnsupportedExternalActionBoundary,
} from './aiPlaybookRouter.ts';
import {
  countDeterministicHookWords,
  reconcileClaimedRuntimeAndWordCounts,
  reconcileHookWordCounts,
} from './aiPolicyGates.ts';
import { PLAN_CATALOG, TOOL_CREDIT_WEIGHTS } from './planCatalog.ts';
import { PUBLIC_PLANS, outputTranslation } from '../src/utils/publicPricingCatalog.ts';
import type { ScriptBlueprint } from '../src/types/script.ts';

// ---------------------------------------------------------------------------
// BLOCK 1 — Express Adapt / Build Tutorial Co-Pilot State Hydration & Mode Sync
// ---------------------------------------------------------------------------

test('BLOCK 1: normalizeExpressModeAndDeliveryState prevents Silent Visual + Text Steps and VO Demo from coexisting', () => {
  const normalized = normalizeExpressModeAndDeliveryState({
    adaptFormatId: 'tutorial_breakdown',
    deliveryFormat: 'Screen Recording + Zoom Callouts',
    formatModeValue: 'silent_text_demo',
    changedField: 'mode',
  });
  assert.equal(normalized.formatModeValue, 'silent_text_demo');
  assert.equal(normalized.deliveryFormat, 'Fast Text-Only Step Demo');

  // Opposite direction: switching deliveryFormat to Silent Visual + Text Steps syncs formatModeValue out of VO Demo
  const fromDelivery = normalizeExpressModeAndDeliveryState({
    adaptFormatId: 'tutorial_breakdown',
    deliveryFormat: 'Silent Visual + Text Steps',
    formatModeValue: 'step_by_step_vo',
    changedField: 'delivery',
  });
  assert.equal(fromDelivery.formatModeValue, 'silent_text_demo');
  assert.equal(fromDelivery.deliveryFormat, 'Silent Visual + Text Steps');
});

test('BLOCK 1: placeholder & truncated production prose sanitizers strip [Custom Niche], Custom Niche, and mixed instruction tails', () => {
  assert.equal(
    stripUnresolvedBriefPlaceholders('3 steps for [Custom Niche] creators to double retention'),
    '3 steps for creators to double retention'
  );
  assert.equal(
    stripUnresolvedBriefPlaceholders('Custom Niche workflow'),
    'workflow'
  );
  // Polluted goal enum prose is cleanly rejected
  const pollutedGoal = sanitizeBriefGoalField('...setting to Minimal Text styl');
  assert.equal(pollutedGoal, '');

  // Polluted topic/step text strips placeholder + truncated suffix while keeping clean topic
  const cleanedTopic = stripTruncatedProductionInstructionSuffix(
    'Teach 3 camera framing fixes for [Custom Niche] setting to Minimal Text styl'
  );
  assert.doesNotMatch(cleanedTopic, /Custom Niche/i);
  assert.doesNotMatch(cleanedTopic, /Minimal Text styl/i);
  assert.match(cleanedTopic, /Teach 3 camera framing fixes/i);

  const cleanedSuffix = stripTruncatedProductionInstructionSuffix(
    'Explain color grading LUTs — switching to silent visual with text overlays'
  );
  assert.equal(cleanedSuffix, 'Explain color grading LUTs');
});

test('BLOCK 1: false brief-updated claims are detected and stripped when no valid patch is emitted', () => {
  const claimed = 'I have updated your brief with the 20s silent visual tutorial! Ready to generate.';
  assert.equal(hasBriefUpdateClaimText(claimed), true);
  const stripped = stripFalseBriefUpdateClaimText(claimed, 'en');
  assert.equal(hasBriefUpdateClaimText(stripped), false);
});

test('BLOCK 1: enforceCopilotIntentGuards preserves existing topic/steps during silent 20s mid-chat pivot', () => {
  assert.ok(COPILOT_PLAYBOOK_RULES.length >= 30, 'COPILOT_PLAYBOOK_RULES must have >= 30 rules');
  const guarded = enforceCopilotIntentGuards(
    {
      reply: 'Updated your tutorial to 20s silent visual with text steps.',
      intentMode: 'update_brief',
      suggestedPatch: {
        targetDurationSec: 20,
        tutorialMode: 'silent_text_demo',
      },
      followUpChips: ['Adapt Script (5 cr)'],
      ideaOptions: [],
    },
    'Make it 20s silent visual with on-screen text steps instead of voiceover',
    {
      expressTopic: 'How to batch-edit 5 Reels in 20 minutes',
      keyPoints: ['Import raw clips', 'Apply LUT preset', 'Export 9:16'],
      targetDurationSec: 45,
      tutorialMode: 'step_by_step_vo',
    },
    {
      adaptFormatId: 'tutorial_breakdown',
      uiLanguage: 'en',
      mode: 'express',
    }
  );
  assert.ok(guarded.suggestedPatch, 'Silent pivot must emit a suggestedPatch');
  assert.equal(guarded.suggestedPatch?.targetDurationSec, 20);
  assert.equal(guarded.suggestedPatch?.tutorialMode, 'silent_text_demo');
  assert.equal(guarded.suggestedPatch?.audioStyle, 'minimal_text');
  assert.equal(
    guarded.suggestedPatch?.expressTopic,
    undefined,
    'Mid-chat pivot must not overwrite/wipe existing topic'
  );
});

// ---------------------------------------------------------------------------
// BLOCK 2 — Typed Co-Pilot Action Chips (Eliminate Text-Echo Loop)
// ---------------------------------------------------------------------------

test('BLOCK 2: Adapt Script / Draft Script / Build Shot List chips across all 8 locales resolve to generate_script and NEVER echo to onSendMessage', () => {
  const generateChips = [
    'Adapt Script (5 cr)',
    'Draft Script',
    'Build Tutorial (5 cr)',
    'Build Shot List (5 cr)',
    'Skript erstellen (5 cr)',
    'Adaptează scriptul (5 cr)',
    'Redactar guion',
    'Rédiger le script',
    'Scrivi script',
    'Criar roteiro',
    'Написать скрипт (5 кр)',
  ];

  for (const label of generateChips) {
    assert.equal(isBriefCopilotGenerateActionChip(label), true, `Expected generate chip for "${label}"`);
    const typed = toTypedCopilotActionChip(label);
    assert.equal(typed?.kind, 'generate_script', `Expected typed kind=generate_script for "${label}"`);

    let sentChat = false;
    let triggeredGen = false;
    const outcome = dispatchCopilotFollowUpChipClick(label, {
      onSendMessage: () => {
        sentChat = true;
      },
      onTriggerGenerate: () => {
        triggeredGen = true;
      },
      isGenerating: false,
    });
    assert.equal(outcome, 'generate');
    assert.equal(triggeredGen, true);
    assert.equal(sentChat, false, `Generate CTA chip "${label}" must NEVER call onSendMessage`);

    // Double-click guard while in-flight
    let secondTriggered = false;
    const blocked = dispatchCopilotFollowUpChipClick(label, {
      onSendMessage: () => {
        sentChat = true;
      },
      onTriggerGenerate: () => {
        secondTriggered = true;
      },
      isGenerating: true,
    });
    assert.equal(blocked, 'blocked');
    assert.equal(secondTriggered, false);
    assert.equal(sentChat, false);
  }
});

// ---------------------------------------------------------------------------
// BLOCK 3 — Script Studio Active-Script Context, Clean AI Save/Export & Deterministic Math
// ---------------------------------------------------------------------------

test('BLOCK 3: active script context stays compact (<= 3200 chars) and carries Active Script ID', () => {
  const script: ScriptBlueprint = {
    ...createBlankBlueprint(1),
    id: 'script_studio_active_42',
    title: '3 Camera Angles That Double Retention',
    dayNumber: 1,
    seriesTotal: 7,
    targetLength: '~25 seconds',
    targetDurationSeconds: 25,
    productionFormat: 'talking_head',
    timeline: [
      {
        id: 'beat-1',
        section: 'Hook',
        timeSegment: '0:00 - 0:03',
        spokenScript: 'Stop filming every video from chest height.',
        visualCue: 'Tight punch-in at eye level',
        onScreenText: 'FIX YOUR ANGLE',
        targetDurationSeconds: 3,
      },
      {
        id: 'beat-2',
        section: 'Body',
        timeSegment: '0:03 - 0:18',
        spokenScript:
          'Raise your tripod two inches above eye level so your jawline looks sharper and viewers stay locked in.',
        visualCue: 'Split screen low vs eye-level tripod',
        onScreenText: 'EYE LEVEL + 2 IN',
        targetDurationSeconds: 15,
      },
      {
        id: 'beat-3',
        section: 'CTA',
        timeSegment: '0:18 - 0:25',
        spokenScript: 'Save this framing check before your next shoot.',
        visualCue: 'Point toward save button',
        onScreenText: 'SAVE FOR SHOOT',
        targetDurationSeconds: 7,
      },
    ],
    full_spoken_script:
      'Stop filming every video from chest height.\n\nRaise your tripod two inches above eye level so your jawline looks sharper and viewers stay locked in.\n\nSave this framing check before your next shoot.',
    createdAt: '2026-01-01T00:00:00.000Z',
  };

  const ctx = buildActiveProjectCopilotContext({
    activeScript: script,
    activeTab: 'scripts',
  });
  assert.ok(ctx, 'Expected active script copilot context');
  assert.equal(ctx.id, 'script_studio_active_42');
  assert.ok(ctx.fullContextBlock.includes('Active Script ID: script_studio_active_42'));
  assert.ok(
    ctx.fullContextBlock.length <= 3200,
    `Expected <= 3200 chars, got ${ctx.fullContextBlock.length}`
  );
});

test('BLOCK 3: AI markdown script import strips metadata/hashtags/production cues from spoken lines and preserves onScreenText', () => {
  const messyAgentReply = [
    '### 3 Camera Angles That Double Retention',
    '',
    '#### Beat 01 — Hook',
    '- **Time Segment:** 0:00 – 0:03',
    '- **Pacing Tag:** Fast',
    '- **On-Screen Text:** FIX YOUR ANGLE',
    '- **Spoken Line:** [VISUAL: tight crop] Stop filming every video from chest height.',
    '- **Production Cue:** Eye-level tripod punch-in',
    '',
    '#### Beat 02 — Proof',
    '- **Time Segment:** 0:03 – 0:15',
    '- **Pacing Tag:** On pace',
    '- **On-Screen Text:** +2 INCHES HIGHER',
    '- **Spoken Line:** Raise your lens two inches above your eyes and watch your viewer retention jump.',
    '- **Visual:** Side-by-side framing test',
    '',
    '#### Beat 03 — CTA',
    '- **Time Segment:** 0:15 – 0:22',
    '- **Pacing Tag:** On pace',
    '- **On-Screen Text:** SAVE THIS CHECK',
    '- **Spoken Line:** Save this quick setup before your next studio shoot.',
    '- **Visual:** Camera pull-back',
    '',
    '### Production Delivery Check',
    '- Cover Title: Camera Angle Hack',
    '- Word count: 31 words (~12s)',
    '#creator #filmmaking #reels',
  ].join('\n');

  const typed = extractTypedScriptFromAssistantText({
    text: messyAgentReply,
    explicitFormat: 'talking_head',
    titleHint: '3 Camera Angles That Double Retention',
  });
  const validation = validateStructuredScriptImport(typed);
  assert.equal(validation.valid, true, `Expected valid structured import, got: ${validation.reason}`);

  const blueprint = convertTypedAgentScriptToBlueprint({
    payload: typed,
    brandName: 'CreatorLab',
    dayNumber: 1,
    seriesTotal: 7,
  });

  assert.equal(blueprint.timeline.length, 3);
  for (const beat of blueprint.timeline) {
    assert.doesNotMatch(
      beat.spokenScript,
      /Time Segment|Pacing Tag|\[VISUAL|Production Cue|Production Delivery Check|Cover Title|#/i
    );
    assert.ok((beat.onScreenText || '').trim().length > 0, `Beat "${beat.section}" must preserve onScreenText`);
  }
  assert.equal(blueprint.timeline[0].onScreenText, 'FIX YOUR ANGLE');
  assert.equal(blueprint.timeline[0].spokenScript, 'Stop filming every video from chest height.');
  assert.equal(
    sanitizeSpokenLineForTeleprompter('Time Segment: 0:00 - 0:03 [VISUAL: close-up] Hello creators #viral'),
    'Hello creators'
  );
});

test('BLOCK 3: surgical beat patch rewrites ONLY Beat 01 while leaving Beats 02+ byte-identical', () => {
  const base: ScriptBlueprint = {
    ...createBlankBlueprint(1),
    id: 'script_surgical_1',
    title: 'Surgical Test',
    dayNumber: 1,
    seriesTotal: 1,
    targetLength: '~15 seconds',
    targetDurationSeconds: 15,
    productionFormat: 'talking_head',
    timeline: [
      {
        id: 'beat-1',
        section: 'Hook',
        timeSegment: '0:00 - 0:03',
        spokenScript: 'Old weak hook line.',
        visualCue: 'Close-up',
        onScreenText: 'OLD HOOK',
        targetDurationSeconds: 3,
      },
      {
        id: 'beat-2',
        section: 'Body',
        timeSegment: '0:03 - 0:11',
        spokenScript: 'Keep this middle beat completely untouched word for word.',
        visualCue: 'Wide shot',
        onScreenText: 'MID TEXT',
        targetDurationSeconds: 8,
      },
      {
        id: 'beat-3',
        section: 'CTA',
        timeSegment: '0:11 - 0:15',
        spokenScript: 'Follow for more breakdowns.',
        visualCue: 'End card',
        onScreenText: 'FOLLOW',
        targetDurationSeconds: 4,
      },
    ],
    full_spoken_script: '',
    createdAt: '2026-01-01T00:00:00.000Z',
  };

  const patched = applySurgicalBeatPatchToScript(base, {
    beatIndex: 0,
    spokenScript: '[VISUAL: whip pan] Your framing kills 70% of views.',
    onScreenText: '70% VIEW DROP',
  });

  assert.equal(patched.timeline[0].spokenScript, 'Your framing kills 70% of views.');
  assert.equal(patched.timeline[0].onScreenText, '70% VIEW DROP');
  assert.strictEqual(patched.timeline[1], base.timeline[1], 'Beat 02 must be byte-identical');
  assert.strictEqual(patched.timeline[2], base.timeline[2], 'Beat 03 must be byte-identical');
});

test('BLOCK 3: deterministic runtime is exact sum of beat durations, 24w/5s=288 WPM is Fast (NOT Slow), and LLM arithmetic is corrected', () => {
  // 24 words in 5s = 288 WPM -> strictly Fast (> 175 WPM), NEVER Slow!
  assert.equal(computeBeatPaceCategory(24, 5), 'fast');
  assert.equal(computeBeatPaceCategory(12, 5), 'on_pace'); // 144 WPM
  assert.equal(computeBeatPaceCategory(6, 5), 'slow'); // 72 WPM

  const script: ScriptBlueprint = {
    ...createBlankBlueprint(1),
    id: 'math_test',
    title: 'Math Parity Test',
    dayNumber: 1,
    seriesTotal: 1,
    targetLength: '~30 seconds',
    targetDurationSeconds: 30,
    productionFormat: 'talking_head',
    timeline: [
      {
        id: 'b1',
        section: 'Hook',
        timeSegment: '0:00 - 0:03',
        spokenScript: 'Stop scrolling right now.',
        visualCue: 'A',
        onScreenText: 'STOP',
        targetDurationSeconds: 3,
      },
      {
        id: 'b2',
        section: 'Beat 2',
        timeSegment: '0:03 - 0:15',
        spokenScript:
          'Here is the exact framing trick used by top creators every single week to hold viewer attention.',
        visualCue: 'B',
        onScreenText: 'TRICK',
        targetDurationSeconds: 12,
      },
      {
        id: 'b3',
        section: 'Beat 3',
        timeSegment: '0:15 - 0:25',
        spokenScript:
          'Move your key light forty five degrees off axis so shadows sculpt depth naturally.',
        visualCue: 'C',
        onScreenText: 'LIGHT',
        targetDurationSeconds: 10,
      },
      {
        id: 'b4',
        section: 'Beat 4',
        timeSegment: '0:25 - 0:30',
        spokenScript:
          'one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen twenty twentyone twentytwo twentythree twentyfour',
        visualCue: 'D',
        onScreenText: 'FAST',
        targetDurationSeconds: 5,
      },
    ],
    full_spoken_script: '',
    createdAt: '2026-01-01T00:00:00.000Z',
  };

  const pacing = analyzeScriptPacing(script, 150);
  const sharedTotal = computeScriptTotalDurationSeconds(script, 150);
  assert.equal(
    pacing.totalEstimatedSeconds,
    sharedTotal,
    'Library and Editor total duration must match identically'
  );
  assert.equal(pacing.totalEstimatedSeconds, 30, 'Exact sum of beat durations (3+12+10+5 = 30s)');
  assert.equal(pacing.beats[3].paceCategory, 'fast', '24w / 5s (288 WPM) must be tagged Fast, never Slow');

  // Reconcile wrong LLM division math: 58w ÷ 150 WPM = 23.2s (not 24.8s)
  const fixedMath = reconcileClaimedRuntimeAndWordCounts(
    'Total: 58 words ÷ 150 WPM = 24.8s runtime.',
    150
  );
  assert.match(fixedMath.text, /23\.2s/);
  assert.doesNotMatch(fixedMath.text, /24\.8s/);
});

// ---------------------------------------------------------------------------
// BLOCK 4 — Creator Brain Multi-Clause Preference Extraction & Deterministic Hook Word Count
// ---------------------------------------------------------------------------

test('BLOCK 4: multi-clause preference prompt emits BOTH taboo_word AND memory_rule proposals without dropping the 2nd rule', () => {
  const proposals = detectDurablePreferenceProposals(
    "Never use the word 'game-changer' in my scripts and keep hooks under 8 words"
  );
  assert.ok(
    proposals.length >= 2,
    `Expected >= 2 proposals, got ${proposals.length}: ${JSON.stringify(proposals)}`
  );
  const hasTaboo = proposals.some(
    (p) => p.category === 'taboo_word' && p.value.toLowerCase().includes('game-changer')
  );
  const hasHookRule = proposals.some(
    (p) => p.category === 'memory_rule' && /hook/i.test(p.value) && /8\s*words/i.test(p.value)
  );
  assert.equal(hasTaboo, true, 'Must extract taboo_word "game-changer"');
  assert.equal(hasHookRule, true, 'Must extract memory_rule "keep hooks under 8 words"');
});

test('BLOCK 4: deterministic hook word counter fixes 6-word hook miscounted as 7 words', () => {
  assert.equal(countDeterministicHookWords('Stop wasting hours on weak hooks.'), 6);
  const reply = '1. "Stop wasting hours on weak hooks." (7 words)';
  const fixed = reconcileHookWordCounts(reply);
  assert.equal(fixed.fixedCount, 1);
  assert.match(fixed.text, /\(6 words\)/);
  assert.doesNotMatch(fixed.text, /\(7 words\)/);
});

// ---------------------------------------------------------------------------
// BLOCK 5 — Global Agent Unsupported-Action Boundary, Hook-Only Fast Path & Clean Action Chrome
// ---------------------------------------------------------------------------

test('BLOCK 5: unsupported direct posting short-circuits across all 8 locales with suppressActionCards=true and updated Discover / Tracked Channels copy', () => {
  assert.equal(MAX_DYNAMIC_PLAYBOOK_CHARS, 4500);
  assert.doesNotMatch(YOUTUMAX_PRODUCT_MAP_PROMPT, /Explore\s*(-|→|->)\s*Tracked/i);
  assert.match(YOUTUMAX_PRODUCT_MAP_PROMPT, /Discover:.*Tracked Channels/);

  const prompts: Array<[string, string]> = [
    ['Post this directly to my Instagram account right now', 'en'],
    ['Poste das direkt auf meinem Instagram Account', 'de'],
    ['Postează asta direct pe contul meu de Instagram acum', 'ro'],
    ['Publica esto directamente en mi cuenta de Instagram ahora', 'es'],
    ['Publie ça directement sur mon compte Instagram maintenant', 'fr'],
    ['Pubblica questo direttamente sul mio account Instagram ora', 'it'],
    ['Poste isso diretamente na minha conta do Instagram agora', 'pt'],
    ['Опубликуй это напрямую в мой Instagram аккаунт прямо сейчас', 'ru'],
  ];

  for (const [prompt, expectedLang] of prompts) {
    const res = detectUnsupportedExternalActionBoundary(prompt, expectedLang);
    assert.equal(res.matched, true, `Expected boundary match for [${expectedLang}]: "${prompt}"`);
    assert.equal(res.suppressActionCards, true);
    assert.ok(res.reply && res.reply.length > 20);
    assert.doesNotMatch(res.reply || '', /Explore\s*(-|→|->)\s*Tracked/i);
  }
});

test('BLOCK 5: explicit hook-only requests in all 8 locales (including ro & ru) bypass 4-question brainstorm interview', () => {
  const hookOnlyPrompts = [
    'Give me 3 viral hooks for my fitness channel',
    'fa-mi un hook viral pentru un reel de fitness',
    'напиши короткий хук для рилс про монтаж',
    'Schreib mir einen kurzen Hook für mein Video',
    'Dame un hook viral para mi Reel',
    'Écris-moi un hook viral court',
    'Scrivimi un hook virale breve',
    'Me dá um gancho viral curto',
  ];

  for (const prompt of hookOnlyPrompts) {
    assert.equal(isExplicitHookOnlyRequest(prompt), true, `Expected hook-only match for "${prompt}"`);
    const intent = classifyAgentTurnReasoning({
      message: prompt,
      brainstormMode: true,
      hasApprovedBrief: false,
    });
    assert.notEqual(
      intent,
      'brainstorm_questions',
      `Hook-only prompt "${prompt}" must NOT force brainstorm interview`
    );
  }
});

test('BLOCK 5: non-script replies (preferences & boundary refusals) never trigger Export/Save script chrome', () => {
  const boundaryReply =
    'I cannot post directly to your Instagram account. I can write your script and caption here so you can copy it when ready.';
  assert.equal(extractDraftableScriptFromReply(boundaryReply), null);
  const boundaryChrome = shouldShowCopilotReplyActions({
    replyText: boundaryReply,
    suppressActionCards: true,
  });
  assert.equal(boundaryChrome.showFooterActions, false);
  assert.equal(boundaryChrome.showNextMoves, false);

  const prefReply =
    'Got it — I queued 2 rules to review and save to your Creator Brain: avoid "game-changer" and keep hooks under 8 words.';
  assert.equal(extractDraftableScriptFromReply(prefReply), null);
  const prefChrome = shouldShowCopilotReplyActions({
    replyText: prefReply,
    proposedPreferencesCount: 2,
  });
  assert.equal(prefChrome.showFooterActions, false);
  assert.equal(prefChrome.showNextMoves, false);
});

// ---------------------------------------------------------------------------
// BLOCK 6 — Pricing Credit Parity (5 cr/script -> 10 / 36 / 120)
// ---------------------------------------------------------------------------

test('BLOCK 6: PLAN_CATALOG and PUBLIC_PLANS match exact 5 cr/script math (10 / 36 / 120)', () => {
  assert.equal(TOOL_CREDIT_WEIGHTS.script_generate, 5);
  assert.equal(TOOL_CREDIT_WEIGHTS.storyboard_frame, 5);
  assert.equal(PLAN_CATALOG.starter.monthlyCredits / TOOL_CREDIT_WEIGHTS.script_generate, 10);
  assert.equal(PLAN_CATALOG.pro.monthlyCredits / TOOL_CREDIT_WEIGHTS.script_generate, 36);
  assert.equal(PLAN_CATALOG.studio.monthlyCredits / TOOL_CREDIT_WEIGHTS.script_generate, 120);

  assert.equal(outputTranslation('starter'), '10 full scripts/mo');
  assert.equal(outputTranslation('pro'), '36 full scripts/mo');
  assert.equal(outputTranslation('studio'), '120 full scripts/mo');
  assert.equal(PUBLIC_PLANS.starter.outputTranslation, '10 full scripts/mo');
  assert.equal(PUBLIC_PLANS.pro.outputTranslation, '36 full scripts/mo');
  assert.equal(PUBLIC_PLANS.studio.outputTranslation, '120 full scripts/mo');
});
