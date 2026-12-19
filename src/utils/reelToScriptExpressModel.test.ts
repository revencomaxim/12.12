import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyViralHookToScript,
  buildAdaptedViralHookCandidates,
  buildExpressGenerateBriefPayload,
  buildInstantPreviewScriptFromReel,
  buildStarterViralReelsForNiche,
  deriveDefaultSubjectTwist,
  extractSourceReelViralHook,
  type ExpressCreatorDnaInput,
} from './reelToScriptExpressModel.ts';
import type { BriefReferenceReelInput } from '../types/scriptBrief.ts';

const SAMPLE_DNA: ExpressCreatorDnaInput = {
  brandName: 'Max Studio',
  handle: 'maxcreator',
  primaryNiche: 'AI Productivity',
  targetAudience: 'Solo Creators',
  toneOfVoice: 'Direct, punchy, practical',
  gearFormat: 'Sony FX3 · 35mm · Soft key light',
  contentOutputLanguage: 'English',
};

const SAMPLE_REEL: BriefReferenceReelInput = {
  shortcode: 'abc123XYZ',
  creatorHandle: '@viral_maker',
  title: 'Stop wasting 4 hours scripting every Reel',
  caption: 'Most creators stare at a blank page. Here is the 3-beat formula I use instead.',
  transcript: 'Stop wasting four hours writing one short video. Do this 3-beat loop instead.',
  views: 1_250_000,
  outlierMultiplier: 4.2,
  durationSec: 35,
  aiBreakdown: {
    hook: 'Stop wasting four hours writing one short video.',
    whyItWorked: 'Instant pain-point opener paired with a specific time promise.',
  },
};

test('extractSourceReelViralHook prioritizes breakdown hook and formats metrics cleanly', () => {
  const summary = extractSourceReelViralHook(SAMPLE_REEL);
  assert.equal(summary.creatorHandle, 'viral_maker');
  assert.equal(summary.originalHook, 'Stop wasting four hours writing one short video.');
  assert.equal(summary.viewsLabel, '1.3M views');
  assert.equal(summary.outlierLabel, '4.2x outlier');
  assert.ok(summary.whyItWorked.includes('pain-point'));
});

test('buildAdaptedViralHookCandidates returns 3 distinct niche-adapted hook angles', () => {
  const twist = deriveDefaultSubjectTwist(SAMPLE_REEL, SAMPLE_DNA);
  assert.ok(twist.includes('AI Productivity'));

  const hooks = buildAdaptedViralHookCandidates(SAMPLE_REEL, SAMPLE_DNA, twist);
  assert.equal(hooks.length, 3);
  assert.deepEqual(
    hooks.map((h) => h.angleId),
    ['curiosity', 'contrarian', 'story_proof']
  );
  for (const hook of hooks) {
    assert.ok(hook.spokenHook.length > 20);
    assert.ok(hook.onScreenText.length > 5);
    assert.ok(hook.whyItWorks.length > 15);
  }
});

test('buildStarterViralReelsForNiche produces 3 concrete niche-tailored starter reels for first-60-second win', () => {
  const starters = buildStarterViralReelsForNiche('Fitness Coaching');
  assert.equal(starters.length, 3);
  for (const preset of starters) {
    assert.ok(preset.reel.shortcode.startsWith('starter_'));
    assert.ok(preset.reel.title.includes('Fitness Coaching'));
    assert.ok((preset.reel.views ?? 0) > 500_000);
  }
});

test('buildExpressGenerateBriefPayload emits a valid /api/scripts/generate-from-brief contract', () => {
  const hooks = buildAdaptedViralHookCandidates(SAMPLE_REEL, SAMPLE_DNA);
  const payload = buildExpressGenerateBriefPayload({
    profileId: 'profile-primary',
    reel: SAMPLE_REEL,
    creatorDna: SAMPLE_DNA,
    subjectTwist: 'How solo creators cut script time to 60 seconds',
    selectedHook: hooks[1],
    targetDurationSec: 35,
    shootStyle: 'talking_head',
  });

  assert.equal(payload.mode, 'adapt_reference');
  assert.equal(payload.profileId, 'profile-primary');
  assert.equal(payload.targetDurationSec, 35);
  assert.equal(payload.hookSelectionMode, 'custom');
  assert.equal(payload.deliveryTone, 'sharp_contrarian');
  assert.deepEqual(payload.answers, {
    subject: 'How solo creators cut script time to 60 seconds',
  });
});

test('buildInstantPreviewScriptFromReel and applyViralHookToScript produce ready-to-film beats and swap Beat 1 cleanly', () => {
  const hooks = buildAdaptedViralHookCandidates(SAMPLE_REEL, SAMPLE_DNA);
  const script = buildInstantPreviewScriptFromReel({
    reel: SAMPLE_REEL,
    creatorDna: SAMPLE_DNA,
    subjectTwist: 'Cut your filming prep in half',
    selectedHook: hooks[0],
    allHooks: hooks,
    targetDurationSec: 35,
    shootStyle: 'talking_head',
  });

  assert.equal(script.timeline.length, 5);
  assert.equal(script.timeline[0].spokenScript, hooks[0].spokenHook);
  assert.equal(script.textHooks?.length, 3);
  assert.equal(script.creativeBrief?.mode, 'adapt_reference');
  assert.equal(script.creativeBrief?.referenceReel?.shortcode, 'abc123XYZ');

  const swapped = applyViralHookToScript(script, {
    spokenHook: hooks[2].spokenHook,
    onScreenText: hooks[2].onScreenText,
  });

  assert.equal(swapped.timeline[0].spokenScript, hooks[2].spokenHook);
  assert.equal(swapped.timeline[0].onScreenText, hooks[2].onScreenText);
  assert.ok(swapped.full_spoken_script?.startsWith(hooks[2].spokenHook));
  // Remaining beats untouched
  assert.equal(swapped.timeline[1].spokenScript, script.timeline[1].spokenScript);
});
