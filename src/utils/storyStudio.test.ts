import test from 'node:test';
import assert from 'node:assert/strict';
import {
  NATIVE_IG_STICKERS as SERVER_STICKERS,
  STORY_CTA_MODES as SERVER_CTA_MODES,
  STORY_FRAME_COUNTS as SERVER_FRAME_COUNTS,
  STORY_SEQUENCE_GOALS as SERVER_GOALS,
  STORY_TONE_PACING as SERVER_TONES,
  STORY_VISUAL_MIXES as SERVER_VISUAL_MIXES,
  buildStoryStudioFilterRulesPrompt,
  clampStoryFrameCount,
  normalizeAndValidateSingleFrame,
  normalizeAndValidateStorySequence,
  resolveStoryStudioConfig,
} from '../../server/storyStudio.ts';
import {
  NATIVE_IG_STICKERS as CLIENT_STICKERS,
  STORY_CTA_MODES as CLIENT_CTA_MODES,
  STORY_FRAME_COUNTS as CLIENT_FRAME_COUNTS,
  STORY_SEQUENCE_GOALS as CLIENT_GOALS,
  STORY_TONE_PACING as CLIENT_TONES,
  STORY_VISUAL_MIXES as CLIENT_VISUAL_MIXES,
} from '../constants/storyStudio';
import {
  applyBrainPolicyToJson,
  buildBrainContext,
  compileBrainPromptBlock,
} from '../../server/creatorBrain.ts';
import {
  buildQuickStoryToolkitRequest,
  buildSingleFrameRegenerateRequest,
  formatAllQuickStoryFramesClipboard,
  normalizeQuickStorySequence,
  normalizeSingleStoryFrame,
} from './quickIgStoriesUtils';
import type { CreatorNervousSystemContext } from './creatorNervousSystem';

const SAMPLE_DNA: CreatorNervousSystemContext = {
  brandName: 'BrewFrame Studio',
  creatorHandle: '@brewframe',
  businessSummary: 'Creator filmmaking & specialty coffee content',
  offer: 'Mobile Lighting Guide',
  niche: 'Photography & Filmmaking',
  targetAudience: 'Solo creators',
  voiceAndTone: 'Warm, crisp, practical',
  contentPillars: ['Lighting', 'Coffee Brewing'],
  channelPulseHighlights: [],
  missingBusinessFields: [],
  contentOutputLanguage: 'English',
  tabooWords: ['game-changer', 'secret sauce'],
  savedCtas: ['DM "BREW" for my morning setup checklist'],
  gearSummary: 'iPhone 15 Pro + window natural light',
  lightingStyle: 'Soft natural window key',
  speakingPaceWpm: 150,
};

test('Server and client Story Studio constants are in 100% parity', () => {
  assert.equal(SERVER_GOALS.length, 7);
  assert.deepEqual(
    SERVER_GOALS.map((g) => g.id),
    CLIENT_GOALS.map((g) => g.id)
  );

  assert.deepEqual(
    SERVER_FRAME_COUNTS.map((f) => f.value),
    [3, 5, 7]
  );
  assert.deepEqual(
    SERVER_FRAME_COUNTS.map((f) => f.value),
    CLIENT_FRAME_COUNTS.map((f) => f.value)
  );

  assert.equal(SERVER_VISUAL_MIXES.length, 4);
  assert.deepEqual(
    SERVER_VISUAL_MIXES.map((v) => v.id),
    CLIENT_VISUAL_MIXES.map((v) => v.id)
  );

  assert.equal(SERVER_TONES.length, 4);
  assert.deepEqual(
    SERVER_TONES.map((t) => t.id),
    CLIENT_TONES.map((t) => t.id)
  );

  assert.equal(SERVER_CTA_MODES.length, 5);
  assert.deepEqual(
    SERVER_CTA_MODES.map((c) => c.id),
    CLIENT_CTA_MODES.map((c) => c.id)
  );

  assert.equal(SERVER_STICKERS.length, 9);
  assert.deepEqual([...SERVER_STICKERS], [...CLIENT_STICKERS]);
});

test('clampStoryFrameCount and resolveStoryStudioConfig normalize valid and invalid inputs safely', () => {
  assert.equal(clampStoryFrameCount(3), 3);
  assert.equal(clampStoryFrameCount(5), 5);
  assert.equal(clampStoryFrameCount(7), 7);
  assert.equal(clampStoryFrameCount(4), 5);
  assert.equal(clampStoryFrameCount(99), 5);

  const cfg = resolveStoryStudioConfig({
    goal: 'poll_to_dm',
    frameCount: 7,
    visualMix: 'static_photo',
    tone: 'direct_punchy',
    ctaMode: 'dm_keyword',
    ctaKeywordOrLabel: '**BREW**',
    pillarNiche: 'Coffee Brewing',
    includeStickers: true,
  });
  assert.equal(cfg.goal, 'poll_to_dm');
  assert.equal(cfg.frameCount, 7);
  assert.equal(cfg.visualMix, 'static_photo');
  assert.equal(cfg.tone, 'direct_punchy');
  assert.equal(cfg.ctaMode, 'dm_keyword');
  assert.equal(cfg.ctaKeywordOrLabel, 'BREW');
  assert.equal(cfg.pillarNiche, 'Coffee Brewing');
  assert.equal(cfg.includeStickers, true);

  // Legacy angle fallback
  const legacyCfg = resolveStoryStudioConfig({
    angle: 'Behind the Scenes',
    frameCount: 3,
    pillarNiche: 'auto',
  });
  assert.equal(legacyCfg.goal, 'behind_the_scenes');
  assert.equal(legacyCfg.frameCount, 3);
  assert.equal(legacyCfg.pillarNiche, '');
});

test('normalizeAndValidateStorySequence enforces exact frameCount, static_photo no-speech rule, and legacy compatibility keys', () => {
  const cfg = resolveStoryStudioConfig({
    goal: 'mini_tutorial',
    frameCount: 5,
    visualMix: 'static_photo',
    tone: 'casual_raw',
    ctaMode: 'reply_story',
    includeStickers: true,
  });

  const seq = normalizeAndValidateStorySequence(
    {
      sequenceTitle: '### **3-Step Morning Window Light**',
      frames: [
        {
          frameNumber: 9,
          role: 'Hook',
          visualType: 'talking_head', // should be overridden to static_photo
          visualDirection: 'Vertical still of coffee cup near bright window',
          spokenScript: 'This should be wiped on static_photo!',
          onScreenText: 'Stop fighting harsh overhead bulbs.',
          stickerSpec: {
            type: 'poll',
            promptText: 'Shoot mostly indoors?',
            options: ['Yes, daily', 'Mix of both'],
            placementNote: 'Lower-center',
          },
          retentionNote: 'Creates contrast right away.',
          estimatedSeconds: 7,
        },
        {
          frameNumber: 2,
          role: 'Step 1',
          visualType: 'broll_text',
          visualDirection: 'Still photo showing side-lit shadows',
          spokenScript: 'Should also be null.',
          onScreenText: 'Turn 45 degrees toward the window.',
          stickerSpec: { type: 'fake_invalid_sticker', promptText: 'Invalid!' },
        },
      ],
    },
    cfg
  );

  assert.equal(seq.sequenceTitle, '3-Step Morning Window Light');
  assert.equal(seq.title, '3-Step Morning Window Light');
  assert.equal(seq.frameCount, 5);
  assert.equal(seq.frames.length, 5);

  seq.frames.forEach((f, idx) => {
    assert.equal(f.frameNumber, idx + 1);
    assert.equal(f.visualType, 'static_photo');
    assert.equal(f.spokenScript, null);
    // Legacy compatibility keys always populated
    assert.ok(f.frameType.length > 0);
    assert.ok(f.visualOrClip.length > 0);
    assert.ok(f.onScreenOrSpoken.length > 0);
  });

  // Valid poll sticker preserved, invalid sticker stripped
  assert.equal(seq.frames[0].stickerSpec?.type, 'poll');
  assert.deepEqual(seq.frames[0].stickerSpec?.options, ['Yes, daily', 'Mix of both']);
  assert.ok(seq.frames[0].optionalSticker.includes('Poll: Shoot mostly indoors?'));
  assert.equal(seq.frames[1].stickerSpec, null);
});

test('normalizeAndValidateStorySequence caps over-spammed stickers to max 3, clears when disabled, and varies monotonous mixed frames', () => {
  const mixedCfg = resolveStoryStudioConfig({
    goal: 'launch_countdown',
    frameCount: 5,
    visualMix: 'mixed',
    tone: 'storytelling',
    ctaMode: 'link_sticker',
    ctaKeywordOrLabel: 'Grab the Kit',
    includeStickers: true,
  });

  const allSameTypeAndAllStickers = {
    sequenceTitle: 'Launch Week',
    frames: Array.from({ length: 5 }, (_, i) => ({
      frameNumber: i + 1,
      role: `Beat ${i + 1}`,
      visualType: 'talking_head',
      visualDirection: 'Direct to camera',
      spokenScript: 'Quick spoken line.',
      onScreenText: `Line ${i + 1}`,
      stickerSpec: {
        type: i === 4 ? 'link' : 'poll',
        promptText: `Sticker ${i + 1}`,
        options: ['A', 'B'],
        placementNote: 'Center',
      },
    })),
  };

  const validated = normalizeAndValidateStorySequence(allSameTypeAndAllStickers, mixedCfg);
  const distinctVisualTypes = new Set(validated.frames.map((f) => f.visualType));
  assert.ok(distinctVisualTypes.size >= 2, 'Mixed visualMix must break single-type monotony');

  const activeStickers = validated.frames.filter((f) => f.stickerSpec !== null);
  assert.ok(activeStickers.length >= 1 && activeStickers.length <= 3);
  assert.equal(validated.frames[4].stickerSpec?.type, 'link');

  // When includeStickers is false, zero stickers remain
  const noStickerCfg = resolveStoryStudioConfig({
    ...mixedCfg,
    includeStickers: false,
  });
  const noStickerSeq = normalizeAndValidateStorySequence(allSameTypeAndAllStickers, noStickerCfg);
  assert.equal(
    noStickerSeq.frames.filter((f) => f.stickerSpec !== null || f.optionalSticker !== '').length,
    0
  );
});

test('normalizeAndValidateSingleFrame and buildSingleFrameRegenerateRequest preserve continuity & constraints', () => {
  const cfg = resolveStoryStudioConfig({
    goal: 'behind_the_scenes',
    frameCount: 5,
    visualMix: 'mixed',
    tone: 'casual_raw',
    ctaMode: 'reply_story',
    includeStickers: true,
  });

  const single = normalizeAndValidateSingleFrame(
    {
      role: 'Behind the Scenes Proof',
      visualType: 'talking_head',
      visualDirection: 'Handheld iPhone 15 Pro clip at desk window',
      spokenScript: 'Here is the exact two-minute lighting tweak I used before hitting record.',
      onScreenText: '2-minute window light tweak',
      stickerSpec: {
        type: 'question_box',
        promptText: 'Ask me anything about this setup',
        placementNote: 'Bottom third',
      },
      retentionNote: 'Shows real behind-the-scenes proof to invite DMs.',
      estimatedSeconds: 11,
    },
    2,
    cfg
  );

  assert.equal(single.frameNumber, 3);
  assert.equal(single.visualType, 'talking_head');
  assert.ok(single.spokenScript?.includes('lighting tweak'));
  assert.equal(single.stickerSpec?.type, 'question_box');

  const req = buildSingleFrameRegenerateRequest({
    frameIndex: 2,
    existingFrames: [normalizeSingleStoryFrame(single, 2)],
    sequenceConfig: {
      goal: 'behind_the_scenes',
      frameCount: 5,
      visualMix: 'mixed',
      tone: 'casual_raw',
      ctaMode: 'reply_story',
      pillarNiche: 'Coffee Brewing',
      includeStickers: true,
      topic: 'Morning shoot prep',
    },
    frameInstruction: 'Make it shorter and punchier',
    creatorDna: SAMPLE_DNA,
    secondaryNiches: ['Coffee Brewing'],
    profileId: 'profile-primary',
  });

  assert.equal(req.frameIndex, 2);
  assert.equal(req.frameInstruction, 'Make it shorter and punchier');
  assert.equal((req.sequenceConfig as Record<string, unknown>).pillarNiche, 'Coffee Brewing');
});

test('Creator Brain ig_stories contract, pillar focus, and applyBrainPolicyToJson taboo gate work end-to-end', async () => {
  const ctx = await buildBrainContext({
    userId: '',
    profileId: 'profile-primary',
    taskType: 'ig_stories',
    topicHint: 'Coffee Brewing',
    goalHint: 'mini_tutorial',
    creatorDna: {
      niche: 'Photography & Filmmaking',
      secondaryNiches: ['Coffee Brewing', 'Desk Setup'],
      gearFormat: 'iPhone 15 Pro + window natural light',
      tabooWords: ['game-changer', 'secret sauce'],
      speakingPaceWpm: 150,
    },
    retrieveContextFn: (async () => ({
      playbook: {
        id: 'pb-1',
        user_id: 'u-1',
        profile_id: 'profile-primary',
        job_id: 'job-1',
        niche_label: 'Photography & Filmmaking',
        videos_analyzed: 30,
        status: 'ready',
        summary: 'Short crisp hooks win.',
        top_hooks: ['Stop lighting from overhead'],
        top_formats: ['POV Hands'],
        pillar_breakdowns: [
          {
            niche: 'Coffee Brewing',
            videos_analyzed: 10,
            top_hooks: ['Stop burning your pour-over'],
            top_formats: ['POV Hands'],
          },
        ],
      } as unknown as Awaited<ReturnType<typeof import('../../server/viralPatternRetriever.ts').retrieveViralPatternContext>>['playbook'],
      personalWinners: [],
      nichePatterns: [],
    })),
    loadDbDnaFn: async () => null,
    loadDbWorkspaceFn: async () => null,
  });

  const block = compileBrainPromptBlock(ctx);
  assert.ok(block.includes('TASK CONTRACT — STORY STUDIO (INSTAGRAM STORIES)'), 'Should include ig_stories module contract');
  assert.ok(block.includes('iPhone 15 Pro'), 'Should preserve gear boundaries');
  assert.ok(block.includes('Coffee Brewing'), 'Should surface matched secondary pillar');

  const filterPrompt = buildStoryStudioFilterRulesPrompt(
    resolveStoryStudioConfig({
      goal: 'mini_tutorial',
      frameCount: 5,
      visualMix: 'mixed',
      tone: 'direct_punchy',
      ctaMode: 'dm_keyword',
      ctaKeywordOrLabel: 'BREW',
      pillarNiche: 'Coffee Brewing',
      includeStickers: true,
    }),
    150
  );
  assert.ok(filterPrompt.includes('EXACTLY 5 sequential frames'));
  assert.ok(filterPrompt.includes('Coffee Brewing'));
  assert.ok(filterPrompt.includes('BREW'));

  const gated = applyBrainPolicyToJson(
    {
      goal: 'mini_tutorial',
      ctaMode: 'dm_keyword',
      frames: [
        {
          frameNumber: 1,
          visualType: 'talking_head',
          onScreenText: 'This pour-over tweak is a game-changer',
          spokenScript: 'My secret sauce is blooming for 45 seconds.',
          stickerSpec: {
            type: 'poll',
            promptText: 'Try this game-changer?',
            options: ['Yes', 'No'],
            placementNote: 'Lower third',
          },
        },
      ],
    },
    ctx,
    { skipKeys: ['visualType', 'type', 'goal', 'visualMix', 'tone', 'ctaMode'] }
  );

  assert.ok(gated.tabooHits.includes('game-changer'));
  assert.ok(gated.tabooHits.includes('secret sauce'));
  assert.ok(!gated.data.frames[0].onScreenText.toLowerCase().includes('game-changer'));
  assert.ok(!gated.data.frames[0].spokenScript.toLowerCase().includes('secret sauce'));
  // Protected enum keys untouched
  assert.equal(gated.data.goal, 'mini_tutorial');
  assert.equal(gated.data.frames[0].visualType, 'talking_head');
  assert.equal(gated.data.frames[0].stickerSpec.type, 'poll');
});

test('Backward compatibility: legacy saved stories without stickerSpec/visualType hydrate and copy cleanly', () => {
  const legacySaved = {
    id: 'legacy-1',
    title: 'Old Saved BTS Arc',
    vibe: 'Raw BTS',
    frames: [
      {
        frameNumber: 1,
        frameRole: 'Hook',
        visualCue: 'Desk shot',
        onScreenText: 'Testing a new workflow today',
        interactiveSticker: 'Poll: Want the steps? (Yes / Skip)',
      },
      {
        frameNumber: 2,
        frameRole: 'Close',
        visualCue: 'Coffee mug',
        onScreenText: 'Reply YES if you want the breakdown',
        interactiveSticker: '',
      },
    ],
  };

  const hydrated = normalizeQuickStorySequence(legacySaved, 3);
  assert.ok(hydrated);
  assert.equal(hydrated.frames.length, 2);
  assert.equal(hydrated.frames[0].stickerSpec, null);
  assert.equal(hydrated.frames[0].interactiveSticker, 'Poll: Want the steps? (Yes / Skip)');

  const clipboard = formatAllQuickStoryFramesClipboard(hydrated);
  assert.ok(clipboard.includes('Old Saved BTS Arc'));
  assert.ok(clipboard.includes('Frame 01 — Hook'));
  assert.ok(clipboard.includes('Interactive Sticker: Poll: Want the steps? (Yes / Skip)'));

  const req = buildQuickStoryToolkitRequest({
    tab: 'daily',
    frameCount: 7,
    angleId: 'behind-the-scenes',
    dailyUpdateInput: 'Testing new espresso dial-in',
    selectedSource: null,
    pastedText: '',
    creatorDna: SAMPLE_DNA,
    secondaryNiches: ['Coffee Brewing'],
    goal: 'behind_the_scenes',
    visualMix: 'mixed',
    tone: 'casual_raw',
    ctaMode: 'dm_keyword',
    ctaKeywordOrLabel: 'BREW',
    pillarNiche: 'Coffee Brewing',
    includeStickers: true,
  });

  assert.equal(req.payload.frameCount, 7);
  assert.equal(req.payload.goal, 'behind_the_scenes');
  assert.equal(req.payload.ctaKeywordOrLabel, 'BREW');
  assert.equal(req.payload.pillarNiche, 'Coffee Brewing');
});
