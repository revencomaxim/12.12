import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildDefaultBriefQuestions,
  mapGlobalReelToBriefInput,
  normalizeGeneratedScriptForStudio,
  resolveInitialBriefState,
  snapBriefDurationSec,
  toggleChipAnswerValue,
} from './scriptBriefModalUtils.ts';
import type { GlobalReelItem } from '../types/reelsFeed.ts';
import type { ScriptBlueprint } from '../types/script.ts';

test('snapBriefDurationSec snaps arbitrary values to allowed durations', () => {
  assert.equal(snapBriefDurationSec(undefined), 35);
  assert.equal(snapBriefDurationSec(22), 20);
  assert.equal(snapBriefDurationSec(33), 35);
  assert.equal(snapBriefDurationSec(47), 45);
  assert.equal(snapBriefDurationSec(62), 60);
  assert.equal(snapBriefDurationSec(120), 90);
});

test('mapGlobalReelToBriefInput extracts clean metadata without copying handle prefix', () => {
  const reel: GlobalReelItem = {
    shortcode: 'REEL77',
    creator_handle: '@barista_pro',
    permalink: 'https://www.instagram.com/reel/REEL77/',
    title: 'Channeling Fix',
    caption: 'Look at the bottomless portafilter.',
    views: 250000,
    likes: 18000,
    comments: 420,
    outlier_score: 5.1,
    engagement_rate: 7.3,
    posted_at: '2026-12-01T00:00:00Z',
    transcript: null,
    thumb_r2_url: null,
    video_r2_url: null,
    video_cached: false,
    last_stats_refresh_at: null,
  };

  const mapped = mapGlobalReelToBriefInput(reel, { transcript: 'Watch the first drip.' });
  assert.equal(mapped.shortcode, 'REEL77');
  assert.equal(mapped.creatorHandle, 'barista_pro');
  assert.equal(mapped.views, 250000);
  assert.equal(mapped.outlierMultiplier, 5.1);
  assert.equal(mapped.transcript, 'Watch the first drip.');
});

test('resolveInitialBriefState resets cleanly when opening fresh vs pre-filling initialBrief', () => {
  const fresh = resolveInitialBriefState({
    mode: 'adapt_reference',
    referenceReel: { shortcode: 'X1', durationSec: 44 },
    initialBrief: null,
  });
  assert.deepEqual(fresh.answers, {});
  assert.equal(fresh.targetDurationSec, 45);
  assert.equal(fresh.shootStyle, 'Talking Head + B-Roll');
  assert.equal(fresh.referenceBlueprint, null);

  const editMode = resolveInitialBriefState({
    mode: 'from_scratch',
    initialBrief: {
      answers: {
        subject: 'Pre-wetting filter papers cleanly',
        video_goal: 'Position / Show Expertise',
      },
      targetDurationSec: 60,
      shootStyle: 'Voiceover + B-Roll',
    },
  });
  assert.equal(editMode.answers.subject, 'Pre-wetting filter papers cleanly');
  assert.equal(editMode.answers.video_goal, 'Position / Show Expertise');
  assert.equal(editMode.targetDurationSec, 60);
  assert.equal(editMode.shootStyle, 'Voiceover + B-Roll');
});

test('buildDefaultBriefQuestions always returns 5 valid fallback questions with required subject', () => {
  const qs = buildDefaultBriefQuestions('adapt_reference', { creatorHandle: 'coach_sam' });
  assert.equal(qs.length, 5);
  assert.equal(qs[0].id, 'subject');
  assert.equal(qs[0].required, true);
  assert.match(qs[0].prompt, /@coach_sam/);
});

test('toggleChipAnswerValue selects and deselects cleanly', () => {
  assert.equal(toggleChipAnswerValue('', 'Attract / Reach', 'single'), 'Attract / Reach');
  assert.equal(toggleChipAnswerValue('Attract / Reach', 'Attract / Reach', 'single'), '');
  assert.equal(
    toggleChipAnswerValue('Custom topic', 'Quick chip', 'text_with_chips'),
    'Quick chip'
  );
});

test('normalizeGeneratedScriptForStudio preserves creativeBrief and existing script identity on Edit Brief', () => {
  const existing = {
    id: 'script-existing-42',
    dayNumber: 9,
    seriesTotal: 30,
    title: 'Old Title',
    subtitle: 'Old Sub',
    category: 'Coffee',
    targetLength: '35s',
    targetDurationSeconds: 35,
    goal: 'Old Goal',
    studioSetup: { framingAndLighting: 'Old Light', bRollNeeded: 'Old BRoll' },
    timeline: [],
    caption: 'Old Caption',
    isFavorite: true,
    createdAt: '2026-12-01T00:00:00.000Z',
    updatedAt: '2026-12-01T00:00:00.000Z',
  } as ScriptBlueprint;

  const updated = normalizeGeneratedScriptForStudio(
    {
      id: 'new-server-id',
      title: 'Boiler Purge Sequence',
      episodeGoal: 'Fix sour morning espresso shots',
      targetDurationSeconds: 45,
      studioSetup: { framingLighting: 'Side key light', bRollNeeded: 'Close-up espresso shot' },
      timeline: [
        {
          section: 'Hook',
          timeSegment: '0:00–0:04',
          targetDurationSeconds: 4,
          spokenScript: 'Your morning shot tastes sour because the group head is cold.',
          visualCue: 'Steam wand purge',
          onScreenText: 'FIX SOUR ESPRESSO',
        },
      ],
      audioDirection: 'Crisp whoosh on steam burst',
      caption: 'Purge for three seconds before locking in.',
      creativeBrief: {
        mode: 'from_scratch',
        answers: { subject: 'Boiler purge sequence' },
        targetDurationSec: 45,
        generatedAt: '2026-12-15T10:00:00.000Z',
      },
    },
    { editingExistingScript: existing }
  );

  assert.equal(updated.id, 'script-existing-42');
  assert.equal(updated.dayNumber, 9);
  assert.equal(updated.isFavorite, true);
  assert.equal(updated.title, 'Boiler Purge Sequence');
  assert.equal(updated.targetDurationSeconds, 45);
  assert.equal(updated.creativeBrief?.targetDurationSec, 45);
  assert.equal(updated.audioDirection, 'Crisp whoosh on steam burst');
  assert.equal(updated.timeline.length, 1);
  assert.equal(updated.timeline[0].targetDurationSeconds, 4);
  assert.match(updated.timeline[0].spokenScript, /cold/);
});

test('normalizeGeneratedScriptForStudio falls back cleanly when only sections are present', () => {
  const normalized = normalizeGeneratedScriptForStudio({
    title: 'Sections Fallback Draft',
    sections: [
      {
        label: 'Hook',
        timecode: '0:00-0:04',
        spoken_line: 'Stop dialing espresso by taste alone.',
        visual_cue: 'Show scale on drip tray',
      },
    ],
  });

  assert.equal(normalized.timeline.length, 1);
  assert.equal(normalized.timeline[0].section, 'Hook');
  assert.equal(normalized.timeline[0].timeSegment, '0:00-0:04');
  assert.equal(normalized.timeline[0].spokenScript, 'Stop dialing espresso by taste alone.');
  assert.match(normalized.full_spoken_script || '', /dialing espresso/);
});
