import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildBrandAwareBrainstormBrief,
  buildStrictThreeTierContextPrompt,
  classifyAgentTurnReasoning,
  computeSpokenScriptMetrics,
  convertTypedAgentScriptToBlueprint,
  detectStrictAgentScriptFormat,
  extractTypedScriptFromAssistantText,
  resolveBoardContextScope,
  resolveDefaultScriptStudioViewMode,
  syncScriptSpokenFieldsFromTimeline,
} from './agentScriptPipelineUtils.ts';

test('resolveBoardContextScope defaults to selected when cards are selected, chat_only when none, and entire_board only on explicit opt-in', () => {
  assert.equal(resolveBoardContextScope({ selectedCardCount: 0 }), 'chat_only');
  assert.equal(resolveBoardContextScope({ selectedCardCount: 2 }), 'selected');
  assert.equal(
    resolveBoardContextScope({ selectedCardCount: 2, manualOverride: 'chat_only' }),
    'chat_only'
  );
  assert.equal(
    resolveBoardContextScope({ selectedCardCount: 0, manualOverride: 'selected' }),
    'chat_only'
  );
  assert.equal(
    resolveBoardContextScope({ selectedCardCount: 0, manualOverride: 'entire_board' }),
    'entire_board'
  );
});

test('buildStrictThreeTierContextPrompt isolates chat_only from board cards and strictly prioritizes Tier 1 > Tier 2 > Tier 3', () => {
  const chatOnlyPrompt = buildStrictThreeTierContextPrompt({
    scope: 'chat_only',
    selectedCards: [],
    allBoardCards: [
      { id: 'c1', title: 'Unrelated Coffee Card', kind: 'note', content: 'Pour-over espresso recipe' },
    ],
    brandDnaBlock: 'Brand Name: Revenco Film',
  });
  assert.ok(chatOnlyPrompt.includes('TIER 1 — CURRENT USER CHAT & CORE IDEA'));
  assert.ok(chatOnlyPrompt.includes('CHAT ONLY (0 board cards attached)'));
  assert.equal(chatOnlyPrompt.includes('Unrelated Coffee Card'), false);

  const selectedOnlyPrompt = buildStrictThreeTierContextPrompt({
    scope: 'selected',
    selectedCards: [
      { id: 'c2', title: 'Lighting Breakdown', kind: 'note', content: 'Single tungsten key at 45 deg' },
    ],
    allBoardCards: [
      { id: 'c1', title: 'Unrelated Coffee Card', kind: 'note', content: 'Pour-over espresso recipe' },
      { id: 'c2', title: 'Lighting Breakdown', kind: 'note', content: 'Single tungsten key at 45 deg' },
    ],
    brandDnaBlock: 'Brand Name: Revenco Film',
  });
  assert.ok(selectedOnlyPrompt.includes('Lighting Breakdown'));
  assert.equal(selectedOnlyPrompt.includes('Unrelated Coffee Card'), false);
});

test('classifyAgentTurnReasoning distinguishes brainstorm, immediate script override, and strategic questions', () => {
  assert.equal(
    classifyAgentTurnReasoning({
      message: 'Why my lighting setup matters',
      brainstormMode: true,
      hasApprovedBrief: false,
    }),
    'brainstorm_questions'
  );
  assert.equal(
    classifyAgentTurnReasoning({
      message: 'Just write the script now about my 1-light setup',
      brainstormMode: true,
      hasApprovedBrief: false,
    }),
    'direct_script'
  );
  assert.equal(
    classifyAgentTurnReasoning({
      message: 'What time of day should I post Reels for filmmakers?',
      brainstormMode: false,
      hasApprovedBrief: false,
    }),
    'strategic_answer'
  );
  assert.equal(
    classifyAgentTurnReasoning({
      message: 'I have a rough idea about why expensive lenses ruin beginner films',
      brainstormMode: false,
      hasApprovedBrief: false,
    }),
    'brainstorm_questions'
  );
});

test('detectStrictAgentScriptFormat never turns a Talking Head script into a silent cinematic shot list', () => {
  assert.equal(
    detectStrictAgentScriptFormat({
      userPrompt: 'Write a talking head script about cinematic lighting mistakes',
      assistantText: '### HOOK\nStop blaming your camera for flat footage.',
    }),
    'talking_head'
  );
  assert.equal(
    detectStrictAgentScriptFormat({
      userPrompt: 'Write a voiceover + b-roll script showing my morning edit workflow',
      assistantText: '### HOOK\nVoiceover: Every edit starts before I open Resolve.',
    }),
    'voiceover_broll'
  );
  assert.equal(
    detectStrictAgentScriptFormat({
      userPrompt: 'Create a hybrid talking head + b-roll reel about color grading',
      assistantText: '### HOOK\nStart on camera then cut to LUT compare.',
    }),
    'hybrid'
  );
  assert.equal(
    detectStrictAgentScriptFormat({
      userPrompt: 'Give me a silent visual-only cinematic shot list with no dialogue',
      assistantText: '### SHOT 1\n0:00-0:03 Low-angle push-in on coffee steam.',
    }),
    'cinematic_shot_list'
  );
});

test('extractTypedScriptFromAssistantText + convertTypedAgentScriptToBlueprint preserve 100% of verbatim spoken dialogue', () => {
  const sampleReply = `### HOOK (0:00–0:03)
> "Stop buying expensive lenses to fix boring lighting." [lean in]

### BEAT 1 (0:03–0:12)
Most creators spend three thousand dollars on glass and then sit right under a harsh ceiling bulb. One bounced key light changes everything.

### CTA (0:12–0:18)
Save this breakdown before your next shoot and comment LIGHT for my diagram.`;

  const extracted = extractTypedScriptFromAssistantText({
    text: sampleReply,
    titleHint: 'Stop Buying Lenses Before Fixing Light',
    userPrompt: 'Write a talking head script about lighting vs lenses',
  });

  assert.equal(extracted.format, 'talking_head');
  assert.equal(extracted.sections.length, 3);
  assert.ok(extracted.full_spoken_script.includes('Stop buying expensive lenses to fix boring lighting.'));
  assert.ok(extracted.full_spoken_script.includes('One bounced key light changes everything.'));
  assert.ok(extracted.full_spoken_script.includes('Save this breakdown before your next shoot'));

  const blueprint = convertTypedAgentScriptToBlueprint({
    payload: extracted,
    brandName: 'Revenco Film',
    dayNumber: 4,
  });

  assert.equal(blueprint.format, 'talking_head');
  assert.equal(blueprint.productionFormat, 'talking_head');
  assert.equal(blueprint.timeline.length, 3);
  assert.ok(blueprint.full_spoken_script?.includes('Stop buying expensive lenses'));
  assert.equal(
    blueprint.timeline[0].spokenScript.includes('Stop buying expensive lenses'),
    true
  );

  // Non-destructive sync + view mode resolution
  assert.equal(resolveDefaultScriptStudioViewMode(blueprint), 'spoken');
  const synced = syncScriptSpokenFieldsFromTimeline(blueprint.timeline, blueprint.full_spoken_script);
  assert.ok(synced.full_spoken_script.includes('One bounced key light changes everything.'));

  const metrics = computeSpokenScriptMetrics(synced.full_spoken_script);
  assert.ok(metrics.wordCount >= 35);
  assert.ok(metrics.estimatedSeconds >= 10);
});

test('buildBrandAwareBrainstormBrief tailors 4 strategy questions with Brand DNA', () => {
  const brief = buildBrandAwareBrainstormBrief({
    ideaText: 'Why solo filmmakers burn out editing',
    brandIdentity: {
      brandName: 'Revenco Film',
      targetAudience: 'solo commercial filmmakers',
      toneOfVoice: 'Calm, tactical, direct',
    },
  });
  assert.ok(brief.q1AngleQuestion.includes('Why solo filmmakers burn out editing'));
  assert.ok(brief.q2HookQuestion.includes('solo commercial filmmakers'));
  assert.equal(brief.q3RecommendedFormat, 'talking_head');
  assert.equal(brief.q1SuggestedAngles.length, 3);
});

test('extractTypedScriptFromAssistantText strips intro preamble and keeps Visual / Action cues out of spoken lines', () => {
  const sample = `A 35-second, zero-fluff talking-head script that exposes why over-edited hooks fail.

### 01 HOOK (0-3s)
- **Visual / Action:** Open mid-motion leaning toward the camera.
- **On-Screen Text:** STOP OVER-EDITING HOOKS
> "My ugliest unedited hook beat my four-hour edit by forty percent."

### 02 BEAT 1 (3-15s)
- **Visual / Action:** Hold phone showing retention graph.
> "Most creators polish transitions when the first line has zero tension."`;

  const extracted = extractTypedScriptFromAssistantText({
    text: sample,
    userPrompt: 'talking head Reel about hooks',
  });

  assert.equal(extracted.sections.length, 2);
  assert.equal(extracted.sections[0].label, 'HOOK');
  assert.equal(extracted.sections[0].spoken_line.includes('Visual / Action'), false);
  assert.equal(extracted.sections[0].spoken_line.includes('A 35-second'), false);
  assert.ok(extracted.sections[0].spoken_line.includes('My ugliest unedited hook'));
  assert.ok(extracted.sections[0].visual_cue?.includes('Open mid-motion'));
  assert.equal(extracted.full_spoken_script.includes('Visual / Action'), false);
});

