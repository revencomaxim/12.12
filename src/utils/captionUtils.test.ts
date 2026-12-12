import test from 'node:test';
import assert from 'node:assert/strict';
import {
  extractPointsFromCarousel,
  extractPointsFromScript,
  flipCaptionListOrder,
  formatCaptionForInstagram,
  insertEmojiAtCursor,
  pickContextualPointEmoji,
} from './captionUtils';
import type { ScriptBlueprint } from '../types/script';
import type { CarouselDeck } from './carouselUtils';

test('formatCaptionForInstagram transforms dense paragraph into paste-ready top-to-bottom emoji list', () => {
  const raw =
    'Your iPhone footage looks flat for one reason. Lock shutter speed to double your frame rate. Position one window at 45 degrees for moody contrast. Drop highlights in DaVinci Resolve instead of slapping on a heavy LUT. Save this before your next shoot! #filmmaking #solocreator #revencofilm';

  const formatted = formatCaptionForInstagram(raw, { style: 'cinematic' });
  const lines = formatted.split('\n');

  assert.ok(lines[0].startsWith('🎬 Your iPhone footage looks flat for one reason.'));
  assert.ok(formatted.includes("Here's the breakdown 👇"));
  assert.ok(formatted.includes('🎥 Lock shutter speed to double your frame rate.'));
  assert.ok(formatted.includes('💡 Position one window at 45 degrees for moody contrast.'));
  assert.ok(formatted.includes('🎨 Drop highlights in DaVinci Resolve instead of slapping on a heavy LUT.'));
  assert.ok(formatted.includes('📌 Save this before your next shoot!'));
  assert.ok(formatted.endsWith('#filmmaking #solocreator #revencofilm'));
});

test('formatCaptionForInstagram supports numbered emoji steps and flipCaptionListOrder reverses points only', () => {
  const raw = [
    '🎬 Stop shooting 60fps for talking heads',
    "Here's the breakdown 👇",
    '🎥 Shoot 24fps at 1/50 shutter',
    '💡 Turn off overhead ceiling lights',
    '✂️ Cut on motion every 3 seconds',
    '💬 Comment your camera below',
    '#cinematography #reels',
  ].join('\n\n');

  const numbered = formatCaptionForInstagram(raw, { style: 'numbered' });
  assert.ok(numbered.includes('1️⃣ Shoot 24fps at 1/50 shutter'));
  assert.ok(numbered.includes('2️⃣ Turn off overhead ceiling lights'));
  assert.ok(numbered.includes('3️⃣ Cut on motion every 3 seconds'));

  const flipped = flipCaptionListOrder(numbered, 'numbered');
  assert.ok(flipped.startsWith('🎬 Stop shooting 60fps for talking heads'));
  assert.ok(flipped.includes('1️⃣ Cut on motion every 3 seconds'));
  assert.ok(flipped.includes('3️⃣ Shoot 24fps at 1/50 shutter'));
  assert.ok(flipped.includes('💬 Comment your camera below'));
  assert.ok(flipped.endsWith('#cinematography #reels'));
});

test('pickContextualPointEmoji selects topic-relevant filmmaking emojis', () => {
  assert.equal(pickContextualPointEmoji('Use window lighting at 45 degrees', 0), '💡');
  assert.equal(pickContextualPointEmoji('Color grade Apple Log in DaVinci Resolve', 1), '🎨');
  assert.equal(pickContextualPointEmoji('Add a subtle whoosh sound effect on the cut', 2), '🎧');
});

test('extractPointsFromScript and extractPointsFromCarousel extract concise caption points', () => {
  const script: ScriptBlueprint = {
    id: 'sc-test',
    dayNumber: 1,
    seriesTotal: 30,
    title: 'Moody Lighting Setup',
    subtitle: 'One light trick',
    category: 'Lighting',
    targetLength: '~35s',
    goal: 'Teach negative fill',
    studioSetup: { framingAndLighting: 'Window key', bRollNeeded: 'B-roll' },
    timeline: [
      { id: 'b1', timeSegment: '0:00-0:04', section: 'Hook', visualCue: '', onScreenText: 'KILL FLAT LIGHT', spokenScript: 'Your room looks flat.' },
      { id: 'b2', timeSegment: '0:04-0:12', section: 'Step 1', visualCue: '', onScreenText: 'TURN OFF CEILING LIGHTS', spokenScript: 'Kill overhead bulbs immediately.' },
      { id: 'b3', timeSegment: '0:12-0:20', section: 'Step 2', visualCue: '', onScreenText: 'USE WINDOW SIDE LIGHT', spokenScript: 'Sit 45 degrees to your window.' },
    ],
    caption: '',
    createdAt: '2026-11-27T00:00:00Z',
    updatedAt: '2026-11-27T00:00:00Z',
  };

  const scriptPts = extractPointsFromScript(script);
  assert.equal(scriptPts.length, 2);
  assert.ok(scriptPts[0].includes('TURN OFF CEILING LIGHTS'));

  const deck: CarouselDeck = {
    id: 'cd-1',
    title: '6am Solo Gym Film',
    subtitle: 'Discipline meets lighting',
    formatLabel: 'Life → Filmmaking Lesson',
    slides: [
      { id: 's1', slideNumber: 1, role: 'Cover', headline: 'Nobody was watching', bodyCopy: 'Swipe', visualDirection: '', layoutCue: '' },
      { id: 's2', slideNumber: 2, role: 'Point 1', headline: 'Set tripod first', bodyCopy: 'Zero hesitation before set 1.', visualDirection: '', layoutCue: '' },
      { id: 's3', slideNumber: 3, role: 'Point 2', headline: 'Backlight the chalk', bodyCopy: 'High contrast grabs attention.', visualDirection: '', layoutCue: '' },
      { id: 's4', slideNumber: 4, role: 'CTA', headline: 'Save this', bodyCopy: 'Try tomorrow.', visualDirection: '', layoutCue: '' },
    ],
    caption: '',
    createdAt: '2026-11-27T00:00:00Z',
    updatedAt: '2026-11-27T00:00:00Z',
  };

  const deckPts = extractPointsFromCarousel(deck);
  assert.equal(deckPts.length, 2);
  assert.ok(deckPts[0].includes('Set tripod first'));
});

test('insertEmojiAtCursor inserts cleanly with trailing space when needed', () => {
  const res = insertEmojiAtCursor('Hook line here', '🔥', 0, 0);
  assert.equal(res.nextText, '🔥 Hook line here');
  assert.equal(res.nextCursor, '🔥 '.length);
});
