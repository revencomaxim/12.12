import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildTeleprompterCueLines,
  formatBeatForReadability,
  isDenseUnformattedBeat,
  splitIntoSpokenSentences,
} from './scriptLineFormatter.ts';
import type { TimelineBeat } from '../types/script.ts';

test('splits 58-word 02 FRAMEWORK OVERVIEW (V-I-S-U-A-L) into 7 distinct breath lines (intro + V, I, S, U, A, L)', () => {
  const frameworkBeat =
    'Here is the six-part VISUAL checklist I run before every travel shoot: V is Vantage, pick an eye-level or low camera angle first. I is Illumination, find one directional light source. S is Subject, isolate one clear focal point. U is Undertone, lock one color palette. A is Audio, record ten seconds of clean room tone. L is Layers, frame foreground depth.';

  const lines = splitIntoSpokenSentences(frameworkBeat);
  assert.equal(lines.length, 7);
  assert.match(lines[0], /VISUAL checklist/i);
  assert.match(lines[1], /^V is Vantage/);
  assert.match(lines[2], /^I is Illumination/);
  assert.match(lines[3], /^S is Subject/);
  assert.match(lines[4], /^U is Undertone/);
  assert.match(lines[5], /^A is Audio/);
  assert.match(lines[6], /^L is Layers/);

  const formatted = formatBeatForReadability(frameworkBeat);
  assert.equal(formatted.split('\n\n').length, 7);
  // Idempotency guarantee
  assert.equal(formatBeatForReadability(formatted), formatted);
});

test('splits 135-word 04 WALKTHROUGH EXAMPLE cleanly without breaking f/2.8, 9:16, e.g., or 0:49', () => {
  const walkthroughBeat =
    'Watch how this works on a real street shoot at 0:49 in Lisbon. First, drop your lens to f/2.8 and frame in 9:16 vertical so the tram sits cleanly in the background. Next, wait for a single warm streetlamp, e.g. outside a bakery window, instead of turning on a flat on-camera LED. Notice how the shadow ratio immediately jumps to 2.8x stronger contrast without adding extra gear. Then capture five seconds of cobblestone footsteps before pressing stop, because real ambient sound makes viewers feel like they stepped into the scene. When you drop that clip into your timeline, trim the first half-second of dead air and let the natural audio lead by three frames. Suddenly a random travel clip looks like an intentional cinema sequence people actually save and rewatch.';

  const lines = splitIntoSpokenSentences(walkthroughBeat);
  assert.ok(lines.length >= 6, `Expected >= 6 breath lines, got ${lines.length}`);

  const rejoined = lines.join(' ');
  assert.ok(rejoined.includes('0:49'), 'Must preserve 0:49 timecode');
  assert.ok(rejoined.includes('f/2.8'), 'Must preserve f/2.8 aperture');
  assert.ok(rejoined.includes('9:16'), 'Must preserve 9:16 aspect ratio');
  assert.ok(rejoined.includes('e.g.'), 'Must preserve e.g. abbreviation');
  assert.ok(rejoined.includes('2.8x'), 'Must preserve 2.8x decimal ratio');

  // Ensure none of the protected tokens were torn across line boundaries
  for (const line of lines) {
    assert.ok(!/\be\.$/.test(line), `Line broke e.g. abbreviation: "${line}"`);
    assert.ok(!/\bf\/2$/.test(line), `Line broke f/2.8 aperture: "${line}"`);
  }

  assert.equal(isDenseUnformattedBeat(walkthroughBeat), true);
  const formatted = formatBeatForReadability(walkthroughBeat);
  assert.equal(isDenseUnformattedBeat(formatted), false);
});

test('formatBeatForReadability is strictly idempotent and preserves custom user-authored newlines', () => {
  const userCustom = 'Line one pause here\nLine two punch it\n\nLine three slow down.';
  assert.equal(formatBeatForReadability(userCustom), userCustom);
  assert.equal(formatBeatForReadability(formatBeatForReadability(userCustom)), userCustom);

  const singleParagraph =
    'Stop filming forty random clips on every trip. Pick three clear story beats before you even unpack your camera.';
  const once = formatBeatForReadability(singleParagraph);
  const twice = formatBeatForReadability(once);
  assert.equal(once, twice);
  assert.ok(once.includes('\n\n'));
});

test('buildTeleprompterCueLines splits sentences > 22 words at natural clause boundaries with valid estSeconds', () => {
  const beats: TimelineBeat[] = [
    {
      id: 'b1',
      section: 'HOOK & PROOF',
      timeSegment: '0:00 - 0:10',
      visualCue: 'Tight close-up',
      onScreenText: '1 LIGHT RULE',
      spokenScript:
        'When you walk into a dim hotel room with zero gear and only fifteen minutes before sunset, drop your tripod near the window, angle your shoulder forty-five degrees, and expose strictly for the highlights on your face.',
      deliveryNote: 'Calm and direct',
    },
    {
      id: 'b2',
      section: 'CTA',
      timeSegment: '0:10 - 0:15',
      visualCue: 'End card',
      onScreenText: 'SAVE THIS',
      spokenScript: 'Save this checklist for your next shoot.',
    },
  ];

  const cues = buildTeleprompterCueLines(beats, 150);
  assert.ok(cues.length >= 3, `Expected ultra-long sentence to split into >= 2 cues + CTA, got ${cues.length}`);
  assert.equal(cues[0].beatLabel, 'HOOK & PROOF');
  assert.equal(cues[cues.length - 1].beatLabel, 'CTA');

  for (const cue of cues) {
    assert.ok(cue.wordCount > 0);
    assert.ok(Number.isFinite(cue.estSeconds) && cue.estSeconds >= 0.8);
    assert.ok(cue.wordCount <= 24, `Cue line too long (${cue.wordCount}w): "${cue.text}"`);
  }
});
