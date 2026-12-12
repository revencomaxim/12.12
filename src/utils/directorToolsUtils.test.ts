import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildDirectorScriptDigest,
  DIRECTOR_TOOLS_META,
  extractDirectorChatNotePayload,
  formatDirectorResultAsCalendarTask,
  formatDirectorResultAsNote,
  isAllowedFrameImageMime,
  SET_RESCUE_PRESETS,
  shouldAutoSaveDirectorReply,
  stripDataUrlPrefix,
} from './directorToolsUtils';
import type { ScriptBlueprint } from '../types/script';

test('DIRECTOR_TOOLS_META covers all 7 AI Director Pro Suite tools across 3 roles', () => {
  assert.equal(DIRECTOR_TOOLS_META.length, 7);
  const groups = new Set(DIRECTOR_TOOLS_META.map((t) => t.group));
  assert.deepEqual(Array.from(groups).sort(), ['cameraman', 'filmmaker', 'social']);
  assert.ok(SET_RESCUE_PRESETS.length >= 6);
});

test('isAllowedFrameImageMime and stripDataUrlPrefix validate and parse camera images', () => {
  assert.equal(isAllowedFrameImageMime('image/jpeg'), true);
  assert.equal(isAllowedFrameImageMime('image/PNG'), true);
  assert.equal(isAllowedFrameImageMime('image/webp'), true);
  assert.equal(isAllowedFrameImageMime('application/pdf'), false);
  assert.equal(isAllowedFrameImageMime(''), false);

  const parsed = stripDataUrlPrefix('data:image/webp;base64,QUJDREVGRw==');
  assert.equal(parsed.mimeType, 'image/webp');
  assert.equal(parsed.base64, 'QUJDREVGRw==');
});

test('buildDirectorScriptDigest compacts beats and setup cleanly', () => {
  const script: ScriptBlueprint = {
    id: 'sc-1',
    dayNumber: 1,
    seriesTotal: 30,
    title: 'Why 60fps Ruins Cinematic Footage',
    subtitle: 'Shutter speed breakdown',
    category: 'Cinematography',
    targetLength: '~40s',
    goal: 'Teach 180 degree shutter rule',
    studioSetup: {
      framingAndLighting: 'Window key light + tungsten practical',
      bRollNeeded: 'Gym slow-mo vs 24fps motion blur',
    },
    timeline: [
      {
        id: 'b1',
        timeSegment: '0:00 - 0:04',
        section: 'Visual Hook',
        visualCue: 'Split screen 24fps vs 60fps',
        onScreenText: 'STOP SHOOTING 60FPS',
        spokenScript: 'Your iPhone footage looks like a soap opera for one reason.',
      },
    ],
    caption: 'Save this for your next shoot.',
    createdAt: '2026-11-26T10:00:00Z',
    updatedAt: '2026-11-26T10:00:00Z',
  };

  const digest = buildDirectorScriptDigest(script);
  assert.ok(digest.includes('Why 60fps Ruins Cinematic Footage'));
  assert.ok(digest.includes('STOP SHOOTING 60FPS'));
  assert.ok(digest.includes('Window key light'));
});

test('formatDirectorResultAsNote and formatDirectorResultAsCalendarTask format outputs cleanly', () => {
  const rescueNote = formatDirectorResultAsNote('set-rescue', {
    calmHeadline: 'One 4-Second Anchor Shot',
    singleActionNow: 'Set phone on gym bench and film chalked hands gripping the bar.',
    exactCameraPlacement: 'Waist height, 2x lens, angled toward window.',
    exactSpokenOrVisualLine: 'Say line 1 right as your hands lock onto the bar.',
    sixtySecondFallback: 'Record 10s voiceover over B-roll later.',
    whyThisSavesTheShoot: 'Gets your visual hook done before overthinking.',
  });
  assert.ok(rescueNote.title.includes('Set Rescue'));
  assert.ok(rescueNote.content.includes('chalked hands'));

  const calTask = formatDirectorResultAsCalendarTask('packaging', {
    coverFrameConcepts: [
      {
        visualFraming: 'Tight medium close-up',
        gridSafeHeadline: '24FPS VS 60FPS',
        colorContrastNote: 'Amber headline on dark teal shadow',
      },
    ],
    captionHook: 'Your shutter speed is breaking motion blur.',
    captionBody: 'Keep shutter at double your frame rate.',
    pinnedComment: 'Drop your camera model below and I will reply with settings.',
    repurposePlays: [],
  });
  assert.equal(calTask.category, 'post');
  assert.ok(calTask.title.includes('24FPS VS 60FPS'));
  assert.ok(calTask.notes.includes('Pinned Comment:'));
});

test('extractDirectorChatNotePayload & shouldAutoSaveDirectorReply classify and format chat replies', () => {
  assert.equal(shouldAutoSaveDirectorReply('Too short'), false);
  assert.equal(
    shouldAutoSaveDirectorReply(
      'Use a 45-degree window key light with 5600K and drop exposure -0.7 EV for moody skin contrast.'
    ),
    true
  );

  const hookNote = extractDirectorChatNotePayload(
    '### **3-Second Retention Opener**\nStart mid-rep before your first word so viewers pause.',
    'social-strategist',
    'Give me a gym hook'
  );
  assert.equal(hookNote.category, 'hook');
  assert.equal(hookNote.title, '3-Second Retention Opener');
  assert.ok(hookNote.content.includes('Prompt: Give me a gym hook'));

  const lightingNote = extractDirectorChatNotePayload(
    '**Moody Darkroom Key Light**: Set shutter to 1/50, ISO 400, 4200K warm practical behind left shoulder.',
    'cinematography-coach'
  );
  assert.equal(lightingNote.category, 'gear-edit');
  assert.ok(lightingNote.title.startsWith('Moody Darkroom Key Light'));
});
