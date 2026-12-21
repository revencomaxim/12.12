import assert from 'node:assert/strict';
import test from 'node:test';
import {
  ALL_ADAPT_FORMAT_IDS,
  BEFORE_AFTER_DELIVERY_PRESETS,
  CINEMATIC_AUDIO_MODE_OPTIONS,
  CINEMATIC_BROLL_DELIVERY_PRESETS,
  FORMAT_ADAPT_REGISTRY,
  LISTICLE_TIPS_DELIVERY_PRESETS,
  POV_DAY_IN_LIFE_DELIVERY_PRESETS,
  STORYTELLING_MINIDOC_DELIVERY_PRESETS,
  TALKING_HEAD_DELIVERY_PRESETS,
  TUTORIAL_BREAKDOWN_DELIVERY_PRESETS,
  VOICEOVER_BROLL_DELIVERY_PRESETS,
  buildCinematicScenePlaceholderChips,
  buildFormatPlaceholderChips,
  getFormatAdaptProfile,
  isDeepVisualAdaptFormatId,
  isShotListFormatId,
  isSilentShotListMode,
  normalizeBeforeAfterRevealMode,
  normalizeCinematicAudioMode,
  normalizeListicleMode,
  normalizePovStyleMode,
  normalizeStorytellingMode,
  normalizeTutorialMode,
  normalizeVoiceoverToneMode,
  resolveFormatDeliverableType,
  resolveReelAdaptFormatId,
} from './formatAdaptRegistry.ts';
import {
  VIDEO_RADAR_FORMATS,
  type VideoRadarFormatId,
} from './videoRadarFormats.ts';
import {
  MULTIMODAL_REEL_ANALYSIS_VERSION,
  normalizeReelAiBreakdown,
} from '../types/reelsFeed.ts';
import {
  DEFAULT_DELIVERY_PRESETS,
  buildExpressAdaptRequestPayload,
  buildExpressTopicPlaceholderChips,
  normalizeGeneratedScriptForStudio,
} from './scriptBriefModalUtils.ts';
import {
  formatHybridStoryboardCopyText,
  formatShotListCopyText,
  getHybridStoryboardBadgeLabel,
  isScriptDraftEmpty,
  isShotListScript,
  resolveStudioCanvasMode,
} from './scriptStudioUtils.ts';
import type { ScriptBlueprint } from '../types/script.ts';

test('FORMAT_ADAPT_REGISTRY covers all 11 canonical VideoRadarFormatIds', () => {
  const canonicalIds = VIDEO_RADAR_FORMATS.map((o) => o.id);
  assert.equal(canonicalIds.length, 11);
  assert.equal(ALL_ADAPT_FORMAT_IDS.length, 11);

  for (const id of canonicalIds) {
    const profile = FORMAT_ADAPT_REGISTRY[id];
    assert.ok(profile, `Missing profile for ${id}`);
    assert.equal(profile.id, id);
    assert.ok(profile.displayLabel.length > 0);
    assert.ok(profile.ctaVerb.length > 0);
    assert.ok(profile.primaryField.label.length > 0);
    assert.ok(profile.secondaryField.label.length > 0);
    assert.ok(profile.deliveryPresets.length >= 2);
  }
});

test('talking_head profile is 100% locked to Sprint B labels and presets', () => {
  const th = getFormatAdaptProfile('talking_head');
  assert.equal(th.deliverableType, 'spoken_script');
  assert.equal(th.ctaVerb, 'Adapt Script');
  assert.equal(th.primaryField.label, 'What is your video about?');
  assert.equal(th.secondaryField.label, 'Your real proof or story detail (optional)');
  assert.equal(th.secondaryField.optional, true);
  assert.deepEqual([...th.deliveryPresets], [...DEFAULT_DELIVERY_PRESETS]);
  assert.deepEqual([...th.deliveryPresets], [...TALKING_HEAD_DELIVERY_PRESETS]);
  assert.equal(th.modeSelector, undefined);
  assert.equal(isShotListFormatId('talking_head'), false);
});

test('cinematic_broll profile defines Shot List metadata, 3 audio modes, and 4 cinematic presets', () => {
  const cb = getFormatAdaptProfile('cinematic_broll');
  assert.equal(cb.deliverableType, 'shot_list');
  assert.equal(cb.defaultProductionFormat, 'cinematic_visual');
  assert.equal(cb.defaultAgentFormat, 'cinematic_shot_list');
  assert.equal(cb.ctaVerb, 'Build Shot List');
  assert.equal(cb.primaryField.label, 'What are you filming & where?');
  assert.equal(cb.secondaryField.label, 'Mood, feeling, or story beat (optional)');
  assert.equal(cb.modeSelector?.options.length, 3);
  assert.deepEqual(
    cb.modeSelector?.options.map((o) => o.value),
    ['music_sfx', 'minimal_text', 'short_vo']
  );
  assert.equal(CINEMATIC_AUDIO_MODE_OPTIONS.length, 3);
  assert.equal(CINEMATIC_BROLL_DELIVERY_PRESETS.length, 4);
  assert.equal(isShotListFormatId('cinematic_broll'), true);
  assert.equal(normalizeCinematicAudioMode('minimal_text'), 'minimal_text');
  assert.equal(normalizeCinematicAudioMode('short_vo'), 'short_vo');
  assert.equal(normalizeCinematicAudioMode('unknown'), 'music_sfx');
});

test('normalizeReelAiBreakdown maps legacy Sprint A 6-value strings cleanly and preserves all 11 canonical IDs', () => {
  const legacyCases: Array<[string, VideoRadarFormatId]> = [
    ['talking_head_broll', 'talking_head'],
    ['text_overlay_loop', 'cinematic_broll'],
    ['vlog_pov', 'pov_day_in_life'],
    ['visual_demo', 'tutorial_breakdown'],
  ];

  for (const [legacy, expected] of legacyCases) {
    const normalized = normalizeReelAiBreakdown({
      analysisVersion: MULTIMODAL_REEL_ANALYSIS_VERSION,
      detectedFormat: legacy,
      whyItOutperformed: 'Test summary',
    });
    assert.ok(normalized, `Expected normalized breakdown for legacy ${legacy}`);
    assert.equal(normalized.detectedFormat, expected);
  }

  for (const id of ALL_ADAPT_FORMAT_IDS) {
    const normalized = normalizeReelAiBreakdown({
      analysisVersion: MULTIMODAL_REEL_ANALYSIS_VERSION,
      detectedFormat: id,
      whyItOutperformed: 'Test summary',
    });
    assert.ok(normalized);
    assert.equal(normalized.detectedFormat, id);
  }
});

test('resolveReelAdaptFormatId enforces strict precedence and safe visual/spoken fallbacks', () => {
  assert.equal(
    resolveReelAdaptFormatId({
      video_format: 'talking_head',
      transcript: 'Here are three reasons why your camera settings matter when filming outdoors today.',
      ai_breakdown: {
        analysisVersion: MULTIMODAL_REEL_ANALYSIS_VERSION,
        detectedFormat: 'cinematic_broll',
        whyItOutperformed: 'Visual reel',
      },
    }),
    'cinematic_broll'
  );

  assert.equal(
    resolveReelAdaptFormatId({
      video_format: 'street_interview',
      transcript: 'Short clip',
    }),
    'street_interview'
  );

  assert.equal(
    resolveReelAdaptFormatId({
      video_format: 'unclassified',
      caption: 'Midnight drive in Tokyo 🌙 #cinematic #broll',
      transcript: '',
      audio_is_original: false,
    }),
    'cinematic_broll'
  );

  assert.equal(
    resolveReelAdaptFormatId({
      video_format: 'unclassified',
      caption: 'Honest founder lesson',
      transcript:
        'Most creators quit right before the algorithm figures out who their audience is because they change their topic every single week instead of sticking with one clear promise for thirty straight days.',
    }),
    'talking_head'
  );
});

test('buildCinematicScenePlaceholderChips generates 3 concise visual chips <= 55 chars with zero plus signs', () => {
  const pillars = ['Espresso Craft', 'Rainy City Walks', 'Gear Setups'];
  const chips = buildCinematicScenePlaceholderChips(pillars);
  assert.equal(chips.length, 3);
  for (const chip of chips) {
    assert.ok(chip.length > 0 && chip.length <= 55, `Chip too long: "${chip}"`);
    assert.equal(chip.includes('+'), false, `Chip must not contain "+": "${chip}"`);
  }

  const delegated = buildExpressTopicPlaceholderChips(
    { contentPillars: pillars },
    null,
    'cinematic_broll'
  );
  assert.equal(delegated.length, 3);
  assert.equal(delegated[0], chips[0]);
});

test('buildExpressAdaptRequestPayload includes adaptFormatId and formatInputs when provided', () => {
  const payload = buildExpressAdaptRequestPayload({
    profileId: 'default',
    referenceReel: {
      shortcode: 'CINE001',
      creatorHandle: 'director_test',
      caption: 'Moody cafe edit',
      transcript: '',
      durationSec: 18,
    },
    topic: 'Rainy night neon street walk in Seoul',
    optionalProof: 'Quiet solitude after midnight',
    durationSelection: 'match_reel',
    inheritedDurationSec: 18,
    durationSource: 'default',
    deliveryFormat: 'Handheld / Gimbal Cinematic',
    videoGoal: 'Match Reference',
    adaptFormatId: 'cinematic_broll',
    formatInputs: {
      sceneSubjectLocation: 'Rainy night neon street walk in Seoul',
      moodOrStoryBeat: 'Quiet solitude after midnight',
      audioMode: 'music_sfx',
    },
  });

  assert.equal(payload.mode, 'express');
  assert.equal(payload.adaptFormatId, 'cinematic_broll');
  assert.deepEqual(payload.formatInputs, {
    sceneSubjectLocation: 'Rainy night neon street walk in Seoul',
    moodOrStoryBeat: 'Quiet solitude after midnight',
    audioMode: 'music_sfx',
  });
});

test('isShotListScript, isScriptDraftEmpty, formatShotListCopyText, and normalizeGeneratedScriptForStudio handle silent shot lists cleanly', () => {
  const shotListScript: ScriptBlueprint = {
    id: 'script-cine-1',
    title: 'Neon Rain Seoul Walk',
    subtitle: 'Visual Cut Sequence',
    category: 'Cinematic B-Roll',
    goal: 'Moody night street sequence',
    format: 'cinematic_shot_list',
    productionFormat: 'cinematic_visual',
    targetLength: '~18s',
    targetDurationSeconds: 18,
    dayNumber: 1,
    seriesTotal: 1,
    caption: 'Late night rain.',
    studioSetup: {
      framingAndLighting: '24mm handheld gimbal under practical neon',
      bRollNeeded: 'Wet pavement reflections',
    },
    createdAt: '2026-12-20T00:00:00.000Z',
    updatedAt: '2026-12-20T00:00:00.000Z',
    timeline: [
      {
        id: 'shot-1',
        timeSegment: '0:00–0:03',
        section: 'Shot 01 — Neon Puddle Reflection',
        visualCue: 'Low-angle gimbal glide over wet asphalt',
        cameraAndFraming: 'Low-angle 24mm gimbal push-in 6 inches above wet pavement',
        actionAndLighting: 'Sneaker steps through magenta neon puddle reflection',
        audioOrCutCue: 'Rain hiss + sub-bass boom on heel strike',
        onScreenText: '',
        spokenScript: '',
        notesOrDeliverable: '60fps slow-mo · 1/120 shutter',
      },
    ],
  };

  assert.equal(isShotListScript(shotListScript), true);
  assert.equal(isScriptDraftEmpty(shotListScript), false);

  const talkingHeadScript: ScriptBlueprint = {
    ...shotListScript,
    format: 'talking_head',
    productionFormat: 'talking_head',
  };
  assert.equal(isShotListScript(talkingHeadScript), false);

  const copied = formatShotListCopyText(shotListScript);
  assert.match(copied, /Neon Rain Seoul Walk — SHOT LIST/);
  assert.match(copied, /01\. Shot 01 — Neon Puddle Reflection \(0:00–0:03\)/);
  assert.match(copied, /Framing & Movement: Low-angle 24mm gimbal push-in/);
  assert.match(copied, /Cut \/ SFX \/ Music: Rain hiss/);

  const normalized = normalizeGeneratedScriptForStudio(
    {
      title: shotListScript.title,
      subtitle: shotListScript.subtitle,
      format: 'cinematic_shot_list',
      productionFormat: 'cinematic_visual',
      targetLength: '~18s',
      targetDurationSeconds: 18,
      caption: shotListScript.caption,
      timeline: shotListScript.timeline,
    },
    { existingCount: 0, seriesTotal: 1 }
  );
  assert.equal(normalized.format, 'cinematic_shot_list');
  assert.equal(normalized.productionFormat, 'cinematic_visual');
  assert.equal(
    normalized.timeline[0].cameraAndFraming,
    'Low-angle 24mm gimbal push-in 6 inches above wet pavement'
  );
  assert.equal(
    normalized.timeline[0].actionAndLighting,
    'Sneaker steps through magenta neon puddle reflection'
  );
  assert.equal(normalized.timeline[0].notesOrDeliverable, '60fps slow-mo · 1/120 shutter');
  assert.equal(normalized.timeline[0].spokenScript, '');
});

// =============================================================================
// SPRINT C2 — DEEP FORMAT PACK 1 REGISTRY, CHIPS, DELIVERABLES & STUDIO ROUTING
// =============================================================================

test('Sprint C2 profiles (voiceover_broll, before_after, pov_day_in_life) define exact CTAs, intake labels, 3-pill mode selectors, and 4 delivery presets', () => {
  const vo = getFormatAdaptProfile('voiceover_broll');
  assert.equal(vo.deliverableType, 'hybrid_storyboard');
  assert.equal(vo.ctaVerb, 'Build VO + B-Roll');
  assert.equal(vo.primaryField.label, 'What are you reflecting on or teaching in the voiceover?');
  assert.equal(
    vo.secondaryField.label,
    'What physical activity or process are you filming underneath? (optional)'
  );
  assert.equal(vo.modeSelector?.id, 'voTone');
  assert.equal(vo.modeSelector?.defaultValue, 'raw_reflection');
  assert.deepEqual(
    vo.modeSelector?.options.map((o) => o.value),
    ['raw_reflection', 'tactical_essay', 'story_narration']
  );
  assert.equal(VOICEOVER_BROLL_DELIVERY_PRESETS.length, 4);

  const ba = getFormatAdaptProfile('before_after');
  assert.equal(ba.deliverableType, 'shot_list');
  assert.equal(ba.ctaVerb, 'Build Transformation');
  assert.equal(ba.primaryField.label, "What is the 'Before' state vs. the 'After' result?");
  assert.equal(
    ba.secondaryField.label,
    'Key steps, tools, or timeframe behind the change (optional)'
  );
  assert.equal(ba.modeSelector?.id, 'revealMode');
  assert.equal(ba.modeSelector?.defaultValue, 'visual_reveal');
  assert.deepEqual(
    ba.modeSelector?.options.map((o) => o.value),
    ['visual_reveal', 'narrated_vo', 'split_comparison']
  );
  assert.equal(BEFORE_AFTER_DELIVERY_PRESETS.length, 4);

  const pov = getFormatAdaptProfile('pov_day_in_life');
  assert.equal(pov.deliverableType, 'shot_list');
  assert.equal(pov.ctaVerb, 'Build POV Storyboard');
  assert.equal(pov.primaryField.label, 'What day, routine, or POV moment are you documenting?');
  assert.equal(
    pov.secondaryField.label,
    'Honest tension, goal, or takeaway of this day (optional)'
  );
  assert.equal(pov.modeSelector?.id, 'povStyle');
  assert.equal(pov.modeSelector?.defaultValue, 'asmr_text');
  assert.deepEqual(
    pov.modeSelector?.options.map((o) => o.value),
    ['asmr_text', 'candid_vo', 'pov_action']
  );
  assert.equal(POV_DAY_IN_LIFE_DELIVERY_PRESETS.length, 4);

  assert.equal(normalizeVoiceoverToneMode('tactical_essay'), 'tactical_essay');
  assert.equal(normalizeVoiceoverToneMode('invalid'), 'raw_reflection');
  assert.equal(normalizeBeforeAfterRevealMode('narrated_vo'), 'narrated_vo');
  assert.equal(normalizeBeforeAfterRevealMode('invalid'), 'visual_reveal');
  assert.equal(normalizePovStyleMode('candid_vo'), 'candid_vo');
  assert.equal(normalizePovStyleMode('invalid'), 'asmr_text');
});

test('resolveFormatDeliverableType, isShotListFormatId, and isSilentShotListMode handle dynamic Sprint C2 modes cleanly', () => {
  assert.equal(isDeepVisualAdaptFormatId('cinematic_broll'), true);
  assert.equal(isDeepVisualAdaptFormatId('voiceover_broll'), true);
  assert.equal(isDeepVisualAdaptFormatId('before_after'), true);
  assert.equal(isDeepVisualAdaptFormatId('pov_day_in_life'), true);
  assert.equal(isDeepVisualAdaptFormatId('talking_head'), false);

  assert.equal(resolveFormatDeliverableType('voiceover_broll'), 'hybrid_storyboard');
  assert.equal(isSilentShotListMode('voiceover_broll'), false);

  assert.equal(
    resolveFormatDeliverableType('before_after', { revealMode: 'visual_reveal' }),
    'shot_list'
  );
  assert.equal(isSilentShotListMode('before_after', { revealMode: 'visual_reveal' }), true);
  assert.equal(
    resolveFormatDeliverableType('before_after', { revealMode: 'split_comparison' }),
    'shot_list'
  );
  assert.equal(isSilentShotListMode('before_after', { revealMode: 'split_comparison' }), true);
  assert.equal(
    resolveFormatDeliverableType('before_after', { revealMode: 'narrated_vo' }),
    'hybrid_storyboard'
  );
  assert.equal(isSilentShotListMode('before_after', { revealMode: 'narrated_vo' }), false);

  assert.equal(
    resolveFormatDeliverableType('pov_day_in_life', { povStyle: 'asmr_text' }),
    'shot_list'
  );
  assert.equal(isSilentShotListMode('pov_day_in_life', { povStyle: 'asmr_text' }), true);
  assert.equal(
    resolveFormatDeliverableType('pov_day_in_life', { povStyle: 'pov_action' }),
    'shot_list'
  );
  assert.equal(isSilentShotListMode('pov_day_in_life', { povStyle: 'pov_action' }), true);
  assert.equal(
    resolveFormatDeliverableType('pov_day_in_life', { povStyle: 'candid_vo' }),
    'hybrid_storyboard'
  );
  assert.equal(isSilentShotListMode('pov_day_in_life', { povStyle: 'candid_vo' }), false);
});

test('buildFormatPlaceholderChips generates 3 concise <= 55 char chips with zero plus signs across all 3 Sprint C2 formats', () => {
  const pillars = ['Color Grading', 'Late Night Filmmaking', 'Solo Studio Craft'];
  const formats: VideoRadarFormatId[] = ['voiceover_broll', 'before_after', 'pov_day_in_life'];

  for (const fmt of formats) {
    const chips = buildFormatPlaceholderChips(fmt, pillars);
    assert.equal(chips.length, 3, `Expected 3 chips for ${fmt}`);
    for (const chip of chips) {
      assert.ok(chip.length > 0 && chip.length <= 55, `Chip too long for ${fmt}: "${chip}"`);
      assert.equal(chip.includes('+'), false, `Chip must not contain "+" for ${fmt}: "${chip}"`);
    }

    const viaModal = buildExpressTopicPlaceholderChips({ contentPillars: pillars }, null, fmt);
    assert.deepEqual(viaModal, chips);
  }
});

test('resolveStudioCanvasMode routes hybrid_storyboard vs shot_list vs talking_head cleanly and formats storyboard copy text', () => {
  const baseScript: ScriptBlueprint = {
    id: 'script-vo-1',
    title: '4 AM Quiet Discipline',
    subtitle: 'VO + B-Roll Storyboard',
    category: 'Filmmaking',
    goal: 'Reflect on quiet reps over loud announcements',
    format: 'voiceover_broll',
    productionFormat: 'voiceover_broll',
    targetLength: '~30s',
    targetDurationSeconds: 30,
    dayNumber: 1,
    seriesTotal: 1,
    caption: 'Quiet reps compound.',
    studioSetup: {
      framingAndLighting: '24mm handheld practical lamp + Shure SM7B VO',
      bRollNeeded: 'Kettle pour, shoes, dawn sidewalk walk',
    },
    createdAt: '2026-12-21T00:00:00.000Z',
    updatedAt: '2026-12-21T00:00:00.000Z',
    timeline: [
      {
        id: 'beat-1',
        timeSegment: '0:00–0:07',
        section: '01 — Opening Counterpoint',
        visualCue: 'Close-up hands pouring kettle into dark ceramic mug',
        cameraAndFraming: 'Close-up 35mm handheld micro-drift on ceramic mug',
        actionAndLighting: 'Steam curls through warm 2700K kitchen lamp before sunrise',
        audioOrCutCue: 'Soft kettle hum ducked -18dB under VO; J-cut into street',
        onScreenText: 'QUIET REPS',
        spokenScript: 'Every time I announced a goal out loud, I felt done before I even started.',
        notesOrDeliverable: 'Record VO close to mic; shoot mug pour at 60fps',
      },
    ],
  };

  assert.equal(resolveStudioCanvasMode(baseScript), 'hybrid_storyboard');
  assert.equal(isShotListScript(baseScript), false);

  // cinematic_broll short_vo keeps format: 'cinematic_shot_list' -> MUST remain 'shot_list'
  const cineShortVo: ScriptBlueprint = {
    ...baseScript,
    format: 'cinematic_shot_list',
    productionFormat: 'voiceover_broll',
  };
  assert.equal(resolveStudioCanvasMode(cineShortVo), 'shot_list');

  // talking_head stays 'talking_head'
  const talkingHead: ScriptBlueprint = {
    ...baseScript,
    format: 'talking_head',
    productionFormat: 'talking_head',
    timeline: [
      {
        id: 'th-1',
        timeSegment: '0:00–0:05',
        section: 'Hook',
        visualCue: 'Chest-up talking head',
        onScreenText: 'STOP ANNOUNCING',
        spokenScript: 'Stop telling everyone your goals before you do the reps.',
      },
    ],
  };
  assert.equal(resolveStudioCanvasMode(talkingHead), 'talking_head');

  const copied = formatHybridStoryboardCopyText(baseScript);
  assert.match(copied, /4 AM Quiet Discipline — VO \+ B-ROLL STORYBOARD/);
  assert.match(copied, /Voiceover: "Every time I announced a goal/);
  assert.match(copied, /B-Roll Framing & Movement: Close-up 35mm handheld/);
  assert.match(copied, /Action & Lighting: Steam curls/);
});

// =============================================================================
// SPRINT C3 — DEEP FORMAT PACK 2 REGISTRY, CHIPS, DELIVERABLES & STUDIO BADGES
// =============================================================================

test('Sprint C3 profiles (storytelling_minidoc, tutorial_breakdown, listicle_tips) define exact CTAs, intake labels, 3-pill mode selectors, and 4 delivery presets', () => {
  const story = getFormatAdaptProfile('storytelling_minidoc');
  assert.equal(story.deliverableType, 'hybrid_storyboard');
  assert.equal(story.ctaVerb, 'Build Storyboard');
  assert.equal(story.primaryField.label, 'What is the story, turning point, or case study?');
  assert.equal(story.secondaryField.label, 'Key plot twist, proof, or lesson learned (optional)');
  assert.equal(story.modeSelector?.id, 'storyMode');
  assert.equal(story.modeSelector?.defaultValue, 'narrated_minidoc');
  assert.deepEqual(
    story.modeSelector?.options.map((o) => o.value),
    ['narrated_minidoc', 'direct_storytime', 'case_study']
  );
  assert.equal(STORYTELLING_MINIDOC_DELIVERY_PRESETS.length, 4);

  const tut = getFormatAdaptProfile('tutorial_breakdown');
  assert.equal(tut.deliverableType, 'hybrid_storyboard');
  assert.equal(tut.ctaVerb, 'Build Tutorial');
  assert.equal(tut.primaryField.label, 'What exact skill, workflow, or setting are you teaching?');
  assert.equal(
    tut.secondaryField.label,
    'Exact steps, values, or common mistake to avoid (optional)'
  );
  assert.equal(tut.modeSelector?.id, 'tutorialMode');
  assert.equal(tut.modeSelector?.defaultValue, 'step_by_step_vo');
  assert.deepEqual(
    tut.modeSelector?.options.map((o) => o.value),
    ['step_by_step_vo', 'camera_demo', 'silent_text_demo']
  );
  assert.equal(TUTORIAL_BREAKDOWN_DELIVERY_PRESETS.length, 4);

  const list = getFormatAdaptProfile('listicle_tips');
  assert.equal(list.deliverableType, 'hybrid_storyboard');
  assert.equal(list.ctaVerb, 'Build Listicle');
  assert.equal(list.primaryField.label, 'What are your tips, mistakes, or rules about?');
  assert.equal(list.secondaryField.label, 'Specific items to include (optional)');
  assert.equal(list.modeSelector?.id, 'listMode');
  assert.equal(list.modeSelector?.defaultValue, 'rapid_spoken_broll');
  assert.deepEqual(
    list.modeSelector?.options.map((o) => o.value),
    ['rapid_spoken_broll', 'punchy_camera_list', 'text_over_visuals']
  );
  assert.equal(LISTICLE_TIPS_DELIVERY_PRESETS.length, 4);

  assert.equal(normalizeStorytellingMode('case_study'), 'case_study');
  assert.equal(normalizeStorytellingMode('invalid'), 'narrated_minidoc');
  assert.equal(normalizeTutorialMode('silent_text_demo'), 'silent_text_demo');
  assert.equal(normalizeTutorialMode('invalid'), 'step_by_step_vo');
  assert.equal(normalizeListicleMode('text_over_visuals'), 'text_over_visuals');
  assert.equal(normalizeListicleMode('invalid'), 'rapid_spoken_broll');
});

test('Sprint C3 dynamic deliverables, silent shot-list detection, and buildExpressAdaptRequestPayload forward modes accurately', () => {
  assert.equal(isDeepVisualAdaptFormatId('storytelling_minidoc'), true);
  assert.equal(isDeepVisualAdaptFormatId('tutorial_breakdown'), true);
  assert.equal(isDeepVisualAdaptFormatId('listicle_tips'), true);

  assert.equal(
    resolveFormatDeliverableType('storytelling_minidoc', { storyMode: 'narrated_minidoc' }),
    'hybrid_storyboard'
  );
  assert.equal(
    resolveFormatDeliverableType('storytelling_minidoc', { storyMode: 'direct_storytime' }),
    'hybrid_storyboard'
  );
  assert.equal(
    isSilentShotListMode('storytelling_minidoc', { storyMode: 'case_study' }),
    false
  );

  assert.equal(
    resolveFormatDeliverableType('tutorial_breakdown', { tutorialMode: 'step_by_step_vo' }),
    'hybrid_storyboard'
  );
  assert.equal(
    resolveFormatDeliverableType('tutorial_breakdown', { tutorialMode: 'camera_demo' }),
    'hybrid_storyboard'
  );
  assert.equal(
    resolveFormatDeliverableType('tutorial_breakdown', { tutorialMode: 'silent_text_demo' }),
    'shot_list'
  );
  assert.equal(
    isSilentShotListMode('tutorial_breakdown', { tutorialMode: 'silent_text_demo' }),
    true
  );
  assert.equal(
    isSilentShotListMode('tutorial_breakdown', { tutorialMode: 'step_by_step_vo' }),
    false
  );

  assert.equal(
    resolveFormatDeliverableType('listicle_tips', { listMode: 'rapid_spoken_broll' }),
    'hybrid_storyboard'
  );
  assert.equal(
    resolveFormatDeliverableType('listicle_tips', { listMode: 'punchy_camera_list' }),
    'hybrid_storyboard'
  );
  assert.equal(
    resolveFormatDeliverableType('listicle_tips', { listMode: 'text_over_visuals' }),
    'shot_list'
  );
  assert.equal(
    isSilentShotListMode('listicle_tips', { listMode: 'text_over_visuals' }),
    true
  );
  assert.equal(
    isSilentShotListMode('listicle_tips', { listMode: 'rapid_spoken_broll' }),
    false
  );

  const payload = buildExpressAdaptRequestPayload({
    profileId: 'default',
    referenceReel: {
      shortcode: 'LIST003',
      creatorHandle: 'fast_creator',
      caption: '3 editing traps',
      transcript: '',
      durationSec: 25,
    },
    topic: '3 lighting mistakes ruining desk videos',
    optionalProof: 'Overhead glare, mixed Kelvin, flat angle',
    durationSelection: 'match_reel',
    inheritedDurationSec: 25,
    durationSource: 'default',
    deliveryFormat: 'Text-Only Visual Showcase',
    videoGoal: 'Match Reference',
    adaptFormatId: 'listicle_tips',
    formatInputs: {
      primaryInput: '3 lighting mistakes ruining desk videos',
      secondaryInput: 'Overhead glare, mixed Kelvin, flat angle',
      listMode: 'text_over_visuals',
    },
  });
  assert.equal(payload.adaptFormatId, 'listicle_tips');
  assert.equal(
    (payload.formatInputs as Record<string, unknown> | undefined)?.listMode,
    'text_over_visuals'
  );
});

test('Sprint C3 buildFormatPlaceholderChips produces 3 concise <= 55 char chips with zero plus signs across all 3 formats', () => {
  const pillars = ['Color Grading', 'Solo Studio Craft', 'Camera Lighting'];
  const formats: VideoRadarFormatId[] = [
    'storytelling_minidoc',
    'tutorial_breakdown',
    'listicle_tips',
  ];

  for (const fmt of formats) {
    const chips = buildFormatPlaceholderChips(fmt, pillars);
    assert.equal(chips.length, 3, `Expected 3 chips for ${fmt}`);
    for (const chip of chips) {
      assert.ok(chip.length > 0 && chip.length <= 55, `Chip too long for ${fmt}: "${chip}"`);
      assert.equal(chip.includes('+'), false, `Chip must not contain "+" for ${fmt}: "${chip}"`);
    }
    const viaModal = buildExpressTopicPlaceholderChips({ contentPillars: pillars }, null, fmt);
    assert.deepEqual(viaModal, chips);
  }
});

test('Sprint C3 Studio canvas routing and getHybridStoryboardBadgeLabel assign contextual badges cleanly', () => {
  const mkScript = (overrides: Partial<ScriptBlueprint>): ScriptBlueprint => ({
    id: 'script-c3-ui',
    title: 'Test C3',
    subtitle: 'Storyboard',
    category: 'Filmmaking',
    goal: 'Teach cleanly',
    format: 'voiceover_broll',
    productionFormat: 'voiceover_broll',
    targetLength: '~35s',
    targetDurationSeconds: 35,
    dayNumber: 1,
    seriesTotal: 1,
    caption: 'Test',
    studioSetup: { framingAndLighting: '35mm', bRollNeeded: 'Desk' },
    createdAt: '2026-12-21T00:00:00.000Z',
    updatedAt: '2026-12-21T00:00:00.000Z',
    timeline: [
      {
        id: 'b1',
        timeSegment: '0:00–0:06',
        section: '01 — Hook',
        visualCue: 'Close-up',
        spokenScript: 'Three lighting habits changed my entire look.',
        onScreenText: '3 LIGHTING HABITS',
      },
    ],
    ...overrides,
  });

  const minidoc = mkScript({
    creativeBrief: {
      mode: 'adapt_reference',
      adaptFormatId: 'storytelling_minidoc',
      formatInputs: { storyMode: 'narrated_minidoc' },
      answers: {},
      targetDurationSec: 45,
      shootStyle: 'Narrated Mini-Doc + B-Roll',
      generatedAt: '2026-12-21T00:00:00.000Z',
    },
  });
  assert.equal(resolveStudioCanvasMode(minidoc), 'hybrid_storyboard');
  assert.equal(getHybridStoryboardBadgeLabel(minidoc), 'Mini-Doc Storyboard');

  const tutorialVo = mkScript({
    creativeBrief: {
      mode: 'adapt_reference',
      adaptFormatId: 'tutorial_breakdown',
      formatInputs: { tutorialMode: 'step_by_step_vo' },
      answers: {},
      targetDurationSec: 35,
      shootStyle: 'Screen / Overhead Demo + VO',
      generatedAt: '2026-12-21T00:00:00.000Z',
    },
  });
  assert.equal(resolveStudioCanvasMode(tutorialVo), 'hybrid_storyboard');
  assert.equal(getHybridStoryboardBadgeLabel(tutorialVo), 'Tutorial Walkthrough');

  const tutorialSilent = mkScript({
    format: 'cinematic_shot_list',
    productionFormat: 'text_over_broll',
    creativeBrief: {
      mode: 'adapt_reference',
      adaptFormatId: 'tutorial_breakdown',
      formatInputs: { tutorialMode: 'silent_text_demo' },
      answers: {},
      targetDurationSec: 20,
      shootStyle: 'Silent Visual Demo + Callout Labels',
      generatedAt: '2026-12-21T00:00:00.000Z',
    },
  });
  assert.equal(resolveStudioCanvasMode(tutorialSilent), 'shot_list');

  const listicleSpoken = mkScript({
    creativeBrief: {
      mode: 'adapt_reference',
      adaptFormatId: 'listicle_tips',
      formatInputs: { listMode: 'rapid_spoken_broll' },
      answers: {},
      targetDurationSec: 20,
      shootStyle: 'Rapid-Fire VO + Visual Proof Cuts',
      generatedAt: '2026-12-21T00:00:00.000Z',
    },
  });
  assert.equal(resolveStudioCanvasMode(listicleSpoken), 'hybrid_storyboard');
  assert.equal(getHybridStoryboardBadgeLabel(listicleSpoken), 'Rapid Listicle Sheet');

  const listicleSilent = mkScript({
    format: 'cinematic_shot_list',
    productionFormat: 'text_over_broll',
    creativeBrief: {
      mode: 'adapt_reference',
      adaptFormatId: 'listicle_tips',
      formatInputs: { listMode: 'text_over_visuals' },
      answers: {},
      targetDurationSec: 20,
      shootStyle: 'Text-Only Visual Showcase',
      generatedAt: '2026-12-21T00:00:00.000Z',
    },
  });
  assert.equal(resolveStudioCanvasMode(listicleSilent), 'shot_list');

  const voDefault = mkScript({
    creativeBrief: {
      mode: 'adapt_reference',
      adaptFormatId: 'voiceover_broll',
      formatInputs: { voTone: 'raw_reflection' },
      answers: {},
      targetDurationSec: 35,
      shootStyle: 'Continuous Process B-Roll + VO',
      generatedAt: '2026-12-21T00:00:00.000Z',
    },
  });
  assert.equal(getHybridStoryboardBadgeLabel(voDefault), 'VO + B-Roll Storyboard');
});


