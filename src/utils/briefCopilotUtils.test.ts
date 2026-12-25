import assert from 'node:assert/strict';
import test from 'node:test';
import {
  applyBriefCopilotPatchToModalState,
  buildCleanPatchSummary,
  dispatchCopilotFollowUpChipClick,
  findLatestCopilotHydratablePatch,
  formatBriefPatchPreviewItems,
  formatCopilotEnumLabel,
  isBriefCopilotGenerateActionChip,
  looksLikeRawJsonLeak,
  mergeCopilotKeyPoints,
  normalizeCopilotAudioStyle,
  normalizeCopilotTutorialMode,
  parseBriefCopilotResponse,
  resolveCopilotPatchCtaLabel,
  resolveUnifiedBriefDnaContext,
  sanitizeCopilotDisplayText,
  sanitizeCopilotSuggestedPatch,
} from './briefCopilotUtils.ts';
import { buildExpressTopicPlaceholderChips } from './scriptBriefModalUtils.ts';

test('shared DNA context matches left-hand Express starter chips and right-hand Co-Pilot niche (no Filmmaking vs Fitness split-brain)', () => {
  const activeProfileDna = {
    brandName: 'Revenco Film',
    handle: '@revenco.film',
    primaryNiche: 'Cinematic Filmmaking',
    secondaryNiches: ['Visual Storytelling', 'Travel Videography'],
    targetAudience: 'Solo filmmakers and indie creators',
    toneOfVoice: 'Direct, raw, tactical',
  };

  const chips = buildExpressTopicPlaceholderChips(activeProfileDna, null, null);
  const unified = resolveUnifiedBriefDnaContext(activeProfileDna);

  assert.equal(unified.primaryNiche, 'Cinematic Filmmaking');
  assert.deepEqual(unified.secondaryNiches, ['Visual Storytelling', 'Travel Videography']);
  assert.equal(unified.nicheDisplayLabel, 'Cinematic Filmmaking');
  assert.ok(unified.pillars.includes('Cinematic Filmmaking'));
  assert.ok(unified.pillars.includes('Visual Storytelling'));
  assert.ok(unified.pillars.includes('Travel Videography'));

  // Left starter chips must reflect the exact same filmmaking/storytelling/travel pillars (never fitness!)
  const combinedChips = chips.join(' ').toLowerCase();
  assert.ok(
    combinedChips.includes('cinematic filmmaking') ||
      combinedChips.includes('visual storytelling') ||
      combinedChips.includes('travel videography')
  );
  assert.equal(combinedChips.includes('fitness'), false);
});

test('sanitizeCopilotDisplayText blocks raw or truncated JSON leaks in UI bubbles', () => {
  const broken = '{\n  "reply": "Here are five ways to adapt that persistence hook for your filmmaking channel';
  assert.equal(looksLikeRawJsonLeak(broken), true);

  const safe = sanitizeCopilotDisplayText(broken);
  assert.equal(
    safe,
    'Here are five ways to adapt that persistence hook for your filmmaking channel'
  );
  assert.equal(safe.includes('{'), false);
  assert.equal(safe.includes('"reply"'), false);

  // Double-encoded nested JSON inside reply
  const nested = JSON.stringify({
    reply: '{"reply":"Clean unwrapped coaching line.","ideaOptions":[]}',
  });
  const parsed = parseBriefCopilotResponse(nested, 'express');
  assert.equal(parsed.reply, 'Clean unwrapped coaching line.');
  assert.equal(parsed.reply.includes('{'), false);
});

test('sanitizeCopilotSuggestedPatch maps both Express and Advanced mode aliases cleanly', () => {
  const expressPatch = sanitizeCopilotSuggestedPatch(
    {
      topic: 'Why 1-light setups beat 3-point lighting',
      proof: 'Shot my highest-retention reel with a single bedside lamp',
      format: 'B-Roll + Voiceover',
      duration: '45s',
      cta: 'Spark Discussion',
      ignoredUnsafeKey: 'nope',
    },
    'express'
  );
  assert.ok(expressPatch);
  assert.equal(expressPatch.expressTopic, 'Why 1-light setups beat 3-point lighting');
  assert.equal(expressPatch.expressProof, 'Shot my highest-retention reel with a single bedside lamp');
  assert.equal(expressPatch.expressDeliveryFormat, 'B-Roll + Voiceover');
  assert.equal(expressPatch.targetDurationSec, 45);
  assert.equal(expressPatch.expressVideoGoal, 'Spark Discussion');
  assert.equal('ignoredUnsafeKey' in expressPatch, false);

  const advancedPatch = sanitizeCopilotSuggestedPatch(
    {
      topic: 'How to pace a 35s travel reel',
      proof: 'Kept 78% retention past second 15',
      format: 'Voiceover + B-Roll',
      hook: 'Stop cutting every half second on travel footage.',
      cta: 'Attract / Reach',
    },
    'advanced'
  );
  assert.ok(advancedPatch);
  assert.equal(advancedPatch.subject, 'How to pace a 35s travel reel');
  assert.equal(advancedPatch.personal_proof, 'Kept 78% retention past second 15');
  assert.equal(advancedPatch.shoot_style, 'Voiceover + B-Roll');
  assert.equal(advancedPatch.hook_angle, 'Stop cutting every half second on travel footage.');
  assert.equal(advancedPatch.video_goal, 'Attract / Reach');
});

test('formatBriefPatchPreviewItems deduplicates videoGoal + goal, skips unchanged no-op fields, and formats enum labels cleanly', () => {
  const preview = formatBriefPatchPreviewItems(
    {
      expressTopic: 'Stop filming tourist travel B-roll',
      keyPoints: [
        'Problem: Tourist mindset — filming everything leaves no story',
        'Rule 1 (One Thread): Follow one narrative thread',
      ],
      keyPointsMode: 'append',
      expressVideoGoal: 'match_reference_cta',
      video_goal: 'match_reference_cta',
      audioStyle: 'short_vo',
      expressDeliveryFormat: 'cinematic_broll',
      shoot_style: 'cinematic_broll',
    },
    {
      expressTopic: 'Old topic',
      expressVideoGoal: 'Match Reel CTA',
      audioStyle: 'music_sfx',
      expressDeliveryFormat: 'Cinematic B-Roll',
      keyPoints: [],
    }
  );

  const keys = preview.map((item) => item.key);
  assert.deepEqual(
    keys,
    ['topic', 'keyPoints', 'audioStyle'],
    'No-op goal and delivery must be skipped, with zero duplicate entries'
  );
  assert.equal(preview.find((i) => i.key === 'audioStyle')?.value, 'Short Voiceover');
  assert.equal(preview.find((i) => i.key === 'keyPoints')?.label, 'Video Core (2 Points)');

  const goalChangedPreview = formatBriefPatchPreviewItems(
    {
      expressVideoGoal: 'match_reference_cta',
      video_goal: 'match_reference_cta',
    },
    {
      expressVideoGoal: 'Grow Followers',
    }
  );
  assert.equal(goalChangedPreview.length, 1);
  assert.equal(goalChangedPreview[0].key, 'goal');
  assert.equal(goalChangedPreview[0].label, 'Video Goal');
  assert.equal(goalChangedPreview[0].value, 'Match Reel CTA');

  const summary = buildCleanPatchSummary(preview, 'Updates topic + goal + goal');
  assert.ok(!summary.includes('goal + goal'), `Summary must strip duplicate goal + goal, got: ${summary}`);
  assert.ok(summary.includes('Video Core'), `Summary should mention Video Core, got: ${summary}`);
});

test('mergeCopilotKeyPoints appends additively without duplicates and replaces cleanly on replace mode', () => {
  const existing = ['Rule 1 (One Thread): Follow one narrative', 'Start with tactile ambient sound'];
  const appended = mergeCopilotKeyPoints(
    existing,
    ['Rule 1 (One Thread): Follow one narrative', 'Rule 2 (Context vs. Content): Wide = context, interaction = content'],
    'append'
  );
  assert.deepEqual(appended, [
    'Rule 1 (One Thread): Follow one narrative',
    'Start with tactile ambient sound',
    'Rule 2 (Context vs. Content): Wide = context, interaction = content',
  ]);

  const replaced = mergeCopilotKeyPoints(
    existing,
    ['New pivot beat 1', 'New pivot beat 2'],
    'replace'
  );
  assert.deepEqual(replaced, ['New pivot beat 1', 'New pivot beat 2']);
});

test('formatCopilotEnumLabel, normalizeCopilotAudioStyle, sanitizeCopilotSuggestedPatch, and resolveCopilotPatchCtaLabel stay consistent', () => {
  assert.equal(formatCopilotEnumLabel('goal', 'match_reference_cta'), 'Match Reel CTA');
  assert.equal(formatCopilotEnumLabel('goal', 'grow_followers'), 'Grow Followers');
  assert.equal(formatCopilotEnumLabel('goal', 'build_trust'), 'Build Trust');
  assert.equal(formatCopilotEnumLabel('goal', 'show_expertise'), 'Show Expertise');
  assert.equal(formatCopilotEnumLabel('goal', 'spark_discussion'), 'Spark Discussion');
  assert.equal(formatCopilotEnumLabel('audioStyle', 'music_sfx'), 'Music + SFX Only');
  assert.equal(formatCopilotEnumLabel('audioStyle', 'minimal_text'), 'Minimal Text Overlay');
  assert.equal(formatCopilotEnumLabel('audioStyle', 'short_vo'), 'Short Voiceover');
  assert.equal(normalizeCopilotAudioStyle('short_voiceover'), 'short_vo');
  assert.equal(normalizeCopilotAudioStyle('music_sfx_only'), 'music_sfx');
  assert.equal(normalizeCopilotAudioStyle('minimal_text_overlay'), 'minimal_text');

  const sanitized = sanitizeCopilotSuggestedPatch(
    {
      topic: 'Travel without tourist B-roll',
      keyPoints: ['- One Thread rule', '2. Context vs. Content shift'],
      keyPointsMode: 'append',
      audioStyle: 'short_voiceover',
      expressVideoGoal: 'match_reference_cta',
      video_goal: 'match_reference_cta',
    },
    'express'
  );
  assert.ok(sanitized);
  assert.deepEqual(sanitized.keyPoints, ['One Thread rule', 'Context vs. Content shift']);
  assert.equal(sanitized.audioStyle, 'short_vo');
  assert.equal(sanitized.expressVideoGoal, 'Match Reel CTA');
  assert.equal(sanitized.video_goal, undefined);
  assert.equal(resolveCopilotPatchCtaLabel('framework_parts', sanitized), 'Add to Video Core');
  assert.equal(
    resolveCopilotPatchCtaLabel('brief_edit', { ...sanitized, keyPointsMode: 'replace' }),
    'Apply to Video Core'
  );
});

test('P0 Bug A: Co-Pilot brief patch auto-hydrates Express Adapt inputs, syncs Tutorial visual setup away from Screen Recording, and unlocks Build Tutorial submit', () => {
  const sanitized = sanitizeCopilotSuggestedPatch(
    {
      skill: 'Remix @blake.ridder step order live in the kitchen as practical proof',
      proof: 'Filming every step live in my kitchen as real-world proof',
      stepsAndValues: [
        'Hook with the live kitchen proof shot instead of a screen recording',
        'Follow the exact beat order from @blake.ridder step by step',
      ],
      visualFormat: 'practical kitchen shots',
      tutorialStyle: 'on_camera_demo',
    },
    'express'
  );

  assert.ok(sanitized);
  assert.equal(
    sanitized.expressTopic,
    'Remix @blake.ridder step order live in the kitchen as practical proof'
  );
  assert.equal(sanitized.expressProof, 'Filming every step live in my kitchen as real-world proof');
  assert.equal(sanitized.keyPoints?.length, 2);
  assert.equal(sanitized.tutorialMode, 'camera_demo');
  assert.equal(normalizeCopilotTutorialMode('on_camera_demo'), 'camera_demo');

  const initialModalState = {
    expressTopic: '',
    expressProof: '',
    expressVideoGoal: 'Match Reel CTA',
    expressDeliveryFormat: 'Screen Recording + Zoom Callouts',
    expressDurationMode: 'match_reel' as const,
    expressFormatModeValue: 'step_by_step_vo',
    briefKeyPoints: [] as string[],
    answers: {} as Record<string, string>,
    angleDrafts: { personal_story: '' },
    storyAngleKey: 'personal_story' as const,
    mustIncludeLine: '',
    targetDurationSec: 35 as const,
    shootStyle: 'Screen Recording + Zoom Callouts',
  };

  const result = applyBriefCopilotPatchToModalState(initialModalState, sanitized, {
    adaptFormatId: 'tutorial_breakdown',
  });

  assert.equal(result.hasChanges, true);
  assert.equal(result.canSubmitExpress, true, 'Primary Express topic filled -> Build Tutorial button must unlock');
  assert.equal(result.nextState.expressTopic, sanitized.expressTopic);
  assert.equal(result.nextState.answers.subject, sanitized.expressTopic);
  assert.equal(result.nextState.expressProof, sanitized.expressProof);
  assert.equal(result.nextState.answers.personal_proof, sanitized.expressProof);
  assert.equal(result.nextState.briefKeyPoints.length, 2);
  assert.notEqual(
    result.nextState.expressDeliveryFormat,
    'Screen Recording + Zoom Callouts',
    'Visual delivery format must swap away from Screen Recording + Zoom Callouts'
  );
  assert.equal(result.nextState.expressDeliveryFormat, 'On-Camera Walkthrough + Cutaways');
  assert.equal(result.nextState.shootStyle, 'On-Camera Walkthrough + Cutaways');
  assert.equal(result.nextState.expressFormatModeValue, 'camera_demo');
  assert.equal(result.changedHighlights.expressTopic, true);
  assert.equal(result.changedHighlights.expressDeliveryFormat, true);
  assert.equal(result.changedHighlights.expressFormatModeValue, true);

  // Even if LLM only puts kitchen/practical context inside topic+proof without explicit format field,
  // tutorial_breakdown still swaps away from Screen Recording + Zoom Callouts
  const implicitResult = applyBriefCopilotPatchToModalState(
    initialModalState,
    {
      expressTopic: 'Kitchen walkthrough remix following the exact order',
      expressProof: 'Filming live in the kitchen as practical proof',
    },
    { adaptFormatId: 'tutorial_breakdown' }
  );
  assert.equal(implicitResult.nextState.expressDeliveryFormat, 'On-Camera Walkthrough + Cutaways');
  assert.equal(implicitResult.nextState.expressFormatModeValue, 'camera_demo');
});

test('P0 Bug B: Generate CTA chips (Adapt Script / Build Tutorial / 8 locales) trigger generate and NEVER send chat messages', () => {
  const generateChips = [
    'Adapt Script (5 cr)',
    'Build Tutorial (5 cr)',
    'Build Shot List (5 cr)',
    'Adapt Script (3 cr)',
    'Generate Script',
    'Skript adaptieren (5 cr)',
    'Tutorial erstellen (5 cr)',
    'Adaptează Script (5 cr)',
    'Adaptar Guion (5 cr)',
    'Adapter le Script (5 cr)',
    'Adatta Script (5 cr)',
    'Adaptar Roteiro (5 cr)',
    'Адаптировать скрипт (5 cr)',
    'Создать туториал (5 cr)',
  ];
  for (const chip of generateChips) {
    assert.equal(
      isBriefCopilotGenerateActionChip(chip),
      true,
      `Expected generate action chip to be detected: "${chip}"`
    );
  }

  const chatChips = [
    'Make hook punchier',
    'Cut pacing to 20s',
    'Add a stronger CTA',
    'Give me 3 B-roll ideas',
    'Kürzerer Einstieg',
    'Сделай хук острее',
  ];
  for (const chip of chatChips) {
    assert.equal(
      isBriefCopilotGenerateActionChip(chip),
      false,
      `Normal follow-up chip must NOT be classified as generate CTA: "${chip}"`
    );
  }

  // Verify exact panel click dispatch: Adapt Script (5 cr) invokes onTriggerGenerate and NEVER onSendMessage
  const sentMessages: string[] = [];
  let triggerGenerateCount = 0;
  const ctaOutcome = dispatchCopilotFollowUpChipClick('Adapt Script (5 cr)', {
    onSendMessage: (txt) => sentMessages.push(String(txt || '')),
    onTriggerGenerate: () => {
      triggerGenerateCount += 1;
    },
  });
  assert.equal(ctaOutcome, 'generate');
  assert.equal(triggerGenerateCount, 1);
  assert.equal(sentMessages.length, 0);

  const tutorialOutcome = dispatchCopilotFollowUpChipClick('Build Tutorial (5 cr)', {
    onSendMessage: (txt) => sentMessages.push(String(txt || '')),
    onTriggerGenerate: () => {
      triggerGenerateCount += 1;
    },
  });
  assert.equal(tutorialOutcome, 'generate');
  assert.equal(triggerGenerateCount, 2);
  assert.equal(sentMessages.length, 0);

  const chatOutcome = dispatchCopilotFollowUpChipClick('Make hook punchier', {
    onSendMessage: (txt) => sentMessages.push(String(txt || '')),
    onTriggerGenerate: () => {
      triggerGenerateCount += 1;
    },
  });
  assert.equal(chatOutcome, 'chat');
  assert.equal(triggerGenerateCount, 2);
  assert.deepEqual(sentMessages, ['Make hook punchier']);

  // Fallback topic recovery helper finds latest assistant patch cleanly
  const recovered = findLatestCopilotHydratablePatch([
    { role: 'user', text: 'remix this in the kitchen' },
    {
      role: 'assistant',
      suggestedPatch: {
        expressTopic: 'Kitchen remix in exact beat order',
        expressDeliveryFormat: 'On-Camera Walkthrough + Cutaways',
      },
    },
  ]);
  assert.equal(recovered?.expressTopic, 'Kitchen remix in exact beat order');
});
