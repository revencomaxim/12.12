import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ALL_PRODUCTION_FORMATS,
  PRODUCTION_FORMAT_META,
  buildBeatUpdatePatchForField,
  detectProductionFormat,
  formatReadyPostPillSummary,
  getStudioColumnsForFormat,
  inferBestProductionFormatForExistingScript,
  isSilentOrVisualBlueprintContext,
  normalizeReadyProjectPayload,
  readBeatDynamicFieldValue,
  readyProjectToScriptBlueprint,
} from './productionFormatUtils.ts';
import type { TimelineBeat } from '../types/script.ts';

test('isSilentOrVisualBlueprintContext detects visual-only and ambient blueprints accurately', () => {
  const silentBlueprint = [
    'VISUAL BLUEPRINT: Moody Gym Solo',
    'Audio Pace: Ambient sound design, no dialogue',
    'Scene-by-Scene Breakdown:',
    '1. 0.0-2.5s Close-up chalk hands',
  ].join('\n');
  assert.equal(isSilentOrVisualBlueprintContext(silentBlueprint), true);

  const talkingBlueprint = [
    'VISUAL BLUEPRINT: Camera Setup Tutorial',
    'Audio Pace: Direct talking head monologue to camera',
    'Beat-Timed Voiceover:',
    '1. Stop shooting in auto mode.',
  ].join('\n');
  assert.equal(isSilentOrVisualBlueprintContext(talkingBlueprint), false);
});

test('detectProductionFormat maps silent blueprint + "script this" to cinematic_visual unless dialogue requested', () => {
  const silentCtx = 'VISUAL BLUEPRINT: Cinematic Coffee Pour\nAudio Pace: Music only, SFX only, no spoken words';
  assert.equal(
    detectProductionFormat({
      manualOverride: 'auto',
      userPrompt: 'script this for me',
      connectedContext: silentCtx,
    }),
    'cinematic_visual'
  );

  assert.equal(
    detectProductionFormat({
      manualOverride: 'auto',
      userPrompt: 'make a talking head script for this',
      connectedContext: silentCtx,
    }),
    'talking_head'
  );

  assert.equal(
    detectProductionFormat({
      manualOverride: 'voiceover_broll',
      userPrompt: 'cinematic shot list',
      connectedContext: silentCtx,
    }),
    'voiceover_broll'
  );
});

test('getStudioColumnsForFormat exposes distinct format-adaptive columns across all 5 formats', () => {
  for (const fmt of ALL_PRODUCTION_FORMATS) {
    const cols = getStudioColumnsForFormat(fmt);
    assert.ok(cols.length >= 2, `Expected columns for ${fmt}`);
    assert.ok(PRODUCTION_FORMAT_META[fmt].label.length > 0);
  }
  const cinCols = getStudioColumnsForFormat('cinematic_visual').map((c) => c.key);
  assert.deepEqual(cinCols, ['cameraAndFraming', 'actionAndLighting', 'audioOrCutCue']);

  const voCols = getStudioColumnsForFormat('voiceover_broll').map((c) => c.key);
  assert.deepEqual(voCols, ['visualCue', 'voiceover', 'audioOrCutCue']);
});

test('readBeatDynamicFieldValue and buildBeatUpdatePatchForField keep visualCue & spokenScript synchronized', () => {
  const beat: TimelineBeat = {
    id: 'b1',
    timeSegment: '0:00–0:03',
    section: 'Shot 1',
    visualCue: 'CU 35mm — Steam rising',
    onScreenText: '',
    spokenScript: '',
    cameraAndFraming: 'CU 35mm',
    actionAndLighting: 'Steam rising against dark slate',
    audioOrCutCue: 'Espresso hiss SFX',
  };

  assert.equal(readBeatDynamicFieldValue(beat, 'cameraAndFraming', 'cinematic_visual'), 'CU 35mm');
  const patch = buildBeatUpdatePatchForField(beat, 'cameraAndFraming', 'Wide 16mm');
  assert.equal(patch.cameraAndFraming, 'Wide 16mm');
  assert.equal(patch.visualCue, 'Wide 16mm — Steam rising against dark slate');
});

test('normalizeReadyProjectPayload enforces No-Junk Guard (< 2 items or false flag) and strips markdown', () => {
  const rejected = normalizeReadyProjectPayload({
    hasValidDeliverable: false,
    rejectionReason: 'Thread only has chatter.',
    title: '**Chatter**',
    productionFormat: 'talking_head',
    items: [{ id: '1', timecode: '0:00', label: 'Note', visual: 'Only one item' }],
  });
  assert.equal(rejected.hasValidDeliverable, false);

  const valid = normalizeReadyProjectPayload({
    hasValidDeliverable: true,
    title: '## **Moody Espresso Sequence**',
    productionFormat: 'cinematic_visual',
    platforms: ['instagram', 'youtube'],
    summaryLine: '**Silent** 14s shot list',
    audioDirection: 'Lo-fi ambient texture + grinder SFX',
    totalDurationSec: 14,
    cameraGearUsed: 'Sony FX3 · 35mm f/1.4',
    items: [
      {
        id: 's1',
        timecode: '0:00–0:03',
        label: 'Shot 1',
        cameraFraming: '**Macro** 35mm slider push-in',
        actionLighting: 'Coffee beans dropping in moody side light',
        audioCue: 'Crisp ceramic clink',
      },
      {
        id: 's2',
        timecode: '0:03–0:08',
        label: 'Shot 2',
        cameraFraming: 'Low-angle extraction CU',
        actionLighting: 'Dark crema pour with warm rim light',
        audioCue: 'Pump hum + match cut',
      },
    ],
  });

  assert.equal(valid.hasValidDeliverable, true);
  assert.equal(valid.title, 'Moody Espresso Sequence');
  assert.equal(valid.items[0].cameraFraming, 'Macro 35mm slider push-in');
  assert.equal(
    formatReadyPostPillSummary({
      productionFormat: valid.productionFormat,
      itemCount: valid.items.length,
      totalDurationSec: valid.totalDurationSec,
    }),
    'Cinematic Shot List · 2 shots · 14s'
  );

  const script = readyProjectToScriptBlueprint({
    payload: valid,
    brandName: 'MorningRoast',
    sourceChatNodeId: 'chat-1',
  });
  assert.equal(script.productionFormat, 'cinematic_visual');
  assert.equal(script.sourceChatNodeId, 'chat-1');
  assert.equal(script.timeline.length, 2);
  assert.equal(script.timeline[0].cameraAndFraming, 'Macro 35mm slider push-in');
  assert.equal(inferBestProductionFormatForExistingScript(script), 'cinematic_visual');
});
