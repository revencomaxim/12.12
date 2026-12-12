import test from 'node:test';
import assert from 'node:assert/strict';
import type { IdeaNote } from '../types/script';
import {
  collectNoteHashtagCounts,
  computeReminderPreset,
  deriveNoteTitle,
  extractInlineHashtags,
  formatReminderStatus,
  generateNoteHashtags,
  getDueReminderNotes,
  getNotePriority,
  getResurfacedNote,
  isNoteReminderDue,
  mergeNoteHashtags,
  normalizeHashtag,
  normalizeNotePriority,
  noteToBrainstormPrompt,
  noteToCarouselSeed,
  sanitizeNoteHashtags,
  sortNotesForDisplay,
} from './notesUtils';

function makeNote(overrides: Partial<IdeaNote> = {}): IdeaNote {
  return {
    id: 'note-1',
    title: '24fps gym warm-up hook',
    content: 'Shoot warm-up set at 24fps with practical warm bulb behind rack.',
    category: 'film-idea',
    status: 'inbox',
    pinned: false,
    remindAt: null,
    snoozeCount: 0,
    createdAt: '2026-11-25T10:00:00.000Z',
    updatedAt: '2026-11-25T10:00:00.000Z',
    ...overrides,
  };
}

test('deriveNoteTitle uses explicit title or extracts clean first-line summary', () => {
  assert.equal(deriveNoteTitle('Long body text', '  Custom Hook  '), 'Custom Hook');
  assert.equal(deriveNoteTitle('\n\nWhy ND filters beat high shutter\nSecond line details'), 'Why ND filters beat high shutter');
  assert.equal(deriveNoteTitle(''), 'Untitled Idea');
  const longLine = 'A very long ADHD brain dump sentence about filming solo in a packed gym without drawing awkward stares from people training nearby';
  const title = deriveNoteTitle(longLine);
  assert.ok(title.length <= 75 && title.endsWith('…'));
});

test('computeReminderPreset calculates accurate future timestamps', () => {
  const base = Date.parse('2026-11-25T14:00:00.000Z');
  assert.equal(computeReminderPreset('none', base), null);
  assert.equal(Date.parse(computeReminderPreset('1h', base)!), base + 3600_000);
  assert.equal(Date.parse(computeReminderPreset('3h', base)!), base + 3 * 3600_000);
  assert.equal(Date.parse(computeReminderPreset('auto_24h', base)!), base + 24 * 3600_000);
  assert.equal(Date.parse(computeReminderPreset('3d', base)!), base + 3 * 24 * 3600_000);

  const tomorrow9 = new Date(computeReminderPreset('tomorrow_9am', base)!);
  assert.equal(tomorrow9.getHours(), 9);
  assert.equal(tomorrow9.getMinutes(), 0);
  assert.ok(tomorrow9.getTime() > base);
});

test('getDueReminderNotes returns only active overdue notes sorted earliest first', () => {
  const now = Date.parse('2026-11-25T15:00:00.000Z');
  const notes: IdeaNote[] = [
    makeNote({ id: 'future', remindAt: '2026-11-25T18:00:00.000Z' }),
    makeNote({ id: 'done-overdue', status: 'implemented', remindAt: '2026-11-25T12:00:00.000Z' }),
    makeNote({ id: 'due-late', remindAt: '2026-11-25T14:30:00.000Z' }),
    makeNote({ id: 'due-early', remindAt: '2026-11-25T13:00:00.000Z' }),
    makeNote({ id: 'no-reminder', remindAt: null }),
  ];

  const due = getDueReminderNotes(notes, now);
  assert.deepEqual(
    due.map((n) => n.id),
    ['due-early', 'due-late']
  );
  assert.equal(isNoteReminderDue(notes[1], now), false);
});

test('getResurfacedNote surfaces stale unimplemented notes older than 48h without future reminders', () => {
  const now = Date.parse('2026-11-25T15:00:00.000Z');
  const notes: IdeaNote[] = [
    makeNote({ id: 'fresh', updatedAt: '2026-11-25T12:00:00.000Z' }),
    makeNote({ id: 'stale-scheduled', updatedAt: '2026-11-20T10:00:00.000Z', remindAt: '2026-11-26T10:00:00.000Z' }),
    makeNote({ id: 'stale-done', status: 'implemented', updatedAt: '2026-11-19T10:00:00.000Z' }),
    makeNote({ id: 'stale-candidate', updatedAt: '2026-11-21T10:00:00.000Z', remindAt: null }),
    makeNote({ id: 'stale-pinned', pinned: true, updatedAt: '2026-11-22T10:00:00.000Z', remindAt: null }),
  ];

  const resurfaced = getResurfacedNote(notes, now);
  assert.equal(resurfaced?.id, 'stale-pinned');
});

test('sortNotesForDisplay prioritizes due reminders, then pinned, then recency, with done last', () => {
  const now = Date.parse('2026-11-25T15:00:00.000Z');
  const notes: IdeaNote[] = [
    makeNote({ id: 'done', status: 'implemented', pinned: true, updatedAt: '2026-11-25T14:59:00.000Z' }),
    makeNote({ id: 'normal-old', updatedAt: '2026-11-24T10:00:00.000Z' }),
    makeNote({ id: 'pinned', pinned: true, updatedAt: '2026-11-24T09:00:00.000Z' }),
    makeNote({ id: 'due', remindAt: '2026-11-25T14:00:00.000Z', updatedAt: '2026-11-24T08:00:00.000Z' }),
    makeNote({ id: 'normal-new', updatedAt: '2026-11-25T14:00:00.000Z' }),
  ];

  const sorted = sortNotesForDisplay(notes, now);
  assert.deepEqual(
    sorted.map((n) => n.id),
    ['due', 'pinned', 'normal-new', 'normal-old', 'done']
  );
});

test('formatReminderStatus and noteToBrainstormPrompt format cleanly', () => {
  const now = Date.parse('2026-11-25T15:00:00.000Z');
  assert.equal(formatReminderStatus(makeNote({ remindAt: '2026-11-25T14:40:00.000Z' }), now), 'Reminder due (20m ago)');
  assert.equal(formatReminderStatus(makeNote({ remindAt: '2026-11-25T16:00:00.000Z' }), now), 'Reminds in 1h');
  assert.equal(formatReminderStatus(makeNote({ status: 'implemented' }), now), 'Implemented');

  assert.equal(
    noteToBrainstormPrompt(makeNote({ title: 'Warm lamp trick', content: 'Place a 2700K bulb behind the monitor.' })),
    'Warm lamp trick\n\nPlace a 2700K bulb behind the monitor.'
  );
  assert.equal(
    noteToBrainstormPrompt(makeNote({ title: 'Place a 2700K bulb…', content: 'Place a 2700K bulb behind the monitor.' })),
    'Place a 2700K bulb behind the monitor.'
  );
});

test('noteToCarouselSeed formats note cleanly and maps categories to carousel pillars', () => {
  const gearNote = makeNote({
    id: 'n-gear',
    title: 'Key light angle',
    content: 'Place key light 45 degrees off camera with negative fill on the far side.',
    category: 'gear-edit',
  });
  const gearSeed = noteToCarouselSeed(gearNote, 1001);
  assert.equal(gearSeed.id, 1001);
  assert.equal(gearSeed.noteId, 'n-gear');
  assert.equal(gearSeed.noteTitle, 'Key light angle');
  assert.equal(gearSeed.suggestedTopic, 'teaching');
  assert.equal(
    gearSeed.prompt,
    'Key light angle\n\nPlace key light 45 degrees off camera with negative fill on the far side.'
  );

  const brollSeed = noteToCarouselSeed(makeNote({ category: 'b-roll' }), 1002);
  assert.equal(brollSeed.suggestedTopic, 'showing');

  const filmSeed = noteToCarouselSeed(makeNote({ category: 'film-idea' }), 1003);
  assert.equal(filmSeed.suggestedTopic, 'all');
});

test('note priority normalizes safely and ranks Important above Normal above Less Important', () => {
  assert.equal(normalizeNotePriority('important'), 'important');
  assert.equal(normalizeNotePriority('low'), 'low');
  assert.equal(normalizeNotePriority('unknown'), 'normal');
  assert.equal(getNotePriority(makeNote()), 'normal');

  const now = Date.parse('2026-11-25T15:00:00.000Z');
  const notes: IdeaNote[] = [
    makeNote({ id: 'low-note', priority: 'low', updatedAt: '2026-11-25T14:50:00.000Z' }),
    makeNote({ id: 'normal-note', priority: 'normal', updatedAt: '2026-11-25T14:40:00.000Z' }),
    makeNote({ id: 'important-note', priority: 'important', updatedAt: '2026-11-24T08:00:00.000Z' }),
    makeNote({ id: 'due-low', priority: 'low', remindAt: '2026-11-25T14:00:00.000Z' }),
  ];

  const sorted = sortNotesForDisplay(notes, now);
  assert.deepEqual(
    sorted.map((n) => n.id),
    ['due-low', 'important-note', 'normal-note', 'low-note']
  );
});

test('normalizeHashtag, sanitizeNoteHashtags, and extractInlineHashtags handle messy input cleanly', () => {
  assert.equal(normalizeHashtag('##S-Log3 '), '#slog3');
  assert.equal(normalizeHashtag('B Roll'), '#broll');
  assert.equal(normalizeHashtag('Română'), '#romana');
  assert.equal(normalizeHashtag('#a'), '');

  assert.deepEqual(
    sanitizeNoteHashtags(['#Hook', 'hook', '24fps', '   ', '#Color Grading']),
    ['#hook', '#24fps', '#colorgrading']
  );
  assert.deepEqual(
    extractInlineHashtags('Try #MatchCut on #24FPS gym footage #matchcut'),
    ['#matchcut', '#24fps']
  );
});

test('generateNoteHashtags combines inline tags, category defaults, content keywords, and creator niche', () => {
  const tags = generateNoteHashtags({
    title: '24fps S-Log3 gym match cut',
    content: 'Use warm practical bulb key light and #soloframing on push day',
    category: 'film-idea',
    niche: 'Fitness & Solo Filmmaking',
  });

  assert.ok(tags.includes('#soloframing'));
  assert.ok(tags.includes('#slog3'));
  assert.ok(tags.includes('#colorgrading'));
  assert.ok(tags.includes('#lighting') || tags.includes('#camerasettings'));
  assert.ok(tags.length <= 6);

  const sparkTags = generateNoteHashtags({
    content: 'Morning espresso ritual at my studio desk',
    category: 'spark',
  });
  assert.ok(sparkTags.includes('#contentidea'));
  assert.ok(sparkTags.length >= 3);
});

test('mergeNoteHashtags, collectNoteHashtagCounts, and noteToBrainstormPrompt preserve and forward hashtags', () => {
  const merged = mergeNoteHashtags(['#custom'], ['#slog3', '#CUSTOM', '#lighting']);
  assert.deepEqual(merged, ['#custom', '#slog3', '#lighting']);

  const counts = collectNoteHashtagCounts([
    makeNote({ id: 'a', hashtags: ['#slog3', '#lighting'] }),
    makeNote({ id: 'b', hashtags: ['#slog3', '#hook'] }),
  ]);
  assert.deepEqual(counts, [
    { tag: '#slog3', count: 2 },
    { tag: '#hook', count: 1 },
    { tag: '#lighting', count: 1 },
  ]);

  const taggedPrompt = noteToBrainstormPrompt(
    makeNote({
      title: 'Gym lighting trick',
      content: 'Place warm lamp behind rack.',
      hashtags: ['#lighting', '#fitnesscreator'],
    })
  );
  assert.equal(
    taggedPrompt,
    'Gym lighting trick\n\nPlace warm lamp behind rack.\n\nHashtags: #lighting #fitnesscreator'
  );
  const carouselSeed = noteToCarouselSeed(
    makeNote({
      title: 'Gym lighting trick',
      content: 'Place warm lamp behind rack.',
      category: 'gear-edit',
      hashtags: ['#lighting'],
    }),
    2026
  );
  assert.ok(carouselSeed.prompt.includes('Hashtags: #lighting'));
});



