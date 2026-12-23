import assert from 'node:assert/strict';
import test from 'node:test';
import {
  looksLikeRawJsonLeak,
  parseBriefCopilotResponse,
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
