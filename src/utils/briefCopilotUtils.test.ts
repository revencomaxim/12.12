import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildCleanPatchSummary,
  formatBriefPatchPreviewItems,
  formatCopilotEnumLabel,
  looksLikeRawJsonLeak,
  mergeCopilotKeyPoints,
  normalizeCopilotAudioStyle,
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
