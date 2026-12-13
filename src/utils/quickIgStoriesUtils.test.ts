import test from 'node:test';
import assert from 'node:assert/strict';
import type { CarouselDeck } from './carouselUtils';
import type { IdeaNote, ScriptBlueprint } from '../types/script';
import type { CreatorNervousSystemContext } from './creatorNervousSystem';
import { toLocalDateKey } from './plannerUtils';
import {
  buildQuickStoryCalendarTaskPayload,
  buildQuickStoryNotePayload,
  buildQuickStorySources,
  buildQuickStoryToolkitRequest,
  formatAllQuickStoryFramesClipboard,
  formatSingleQuickStoryFrameClipboard,
  normalizeQuickStorySequence,
  resolveDefaultQuickStorySourceId,
} from './quickIgStoriesUtils';

const MOCK_SCRIPTS: ScriptBlueprint[] = [
  {
    id: 'script-1',
    dayNumber: 1,
    seriesTotal: 1,
    title: '### Why **Most Creators** Fail Lighting',
    subtitle: 'Lighting basics',
    category: 'Lighting',
    targetLength: '45s',
    goal: 'Teach 1-light key placement',
    studioSetup: { framingAndLighting: 'Soft key 45deg', bRollNeeded: 'Meter shot' },
    caption: 'Lighting matters',
    timeline: [
      {
        id: 'b1',
        timeSegment: '0:00',
        section: 'Hook',
        visualCue: 'Side-by-side harsh vs soft key',
        onScreenText: 'Stop buying brighter lights',
        spokenScript: 'Your light is too bright because it is too far away.',
      },
    ],
    createdAt: '2026-04-01T10:00:00.000Z',
    updatedAt: '2026-04-02T10:00:00.000Z',
  },
];

const MOCK_CAROUSELS: CarouselDeck[] = [
  {
    id: 'deck-9',
    title: '**5 Lighting Mistakes**',
    topic: 'Lighting',
    aspectRatio: '4:5',
    themeId: 'obsidian',
    slides: [
      {
        id: 's1',
        index: 0,
        role: 'cover',
        headline: '5 Lighting Mistakes',
        body: 'Why your skin tones look flat.',
      },
    ],
    createdAt: '2026-04-01T10:00:00.000Z',
    updatedAt: '2026-04-02T10:00:00.000Z',
  } as unknown as CarouselDeck,
];

const MOCK_NOTES: IdeaNote[] = [
  {
    id: 'note-7',
    title: '# Quick lens test note',
    content: 'Shot on 28-70mm f/2.8 at golden hour.',
    category: 'spark',
    status: 'inbox',
    priority: 'normal',
    pinned: false,
    remindAt: null,
    snoozeCount: 0,
    createdAt: '2026-04-01T10:00:00.000Z',
    updatedAt: '2026-04-02T10:00:00.000Z',
  },
];

const MOCK_DNA: CreatorNervousSystemContext = {
  brandName: 'Cinematrix Lab',
  creatorHandle: '@cinematrix',
  businessSummary: 'Solo creator filmmaking education',
  offer: 'Lighting LUT & Kit Guide',
  niche: 'Filmmaking & Gear',
  targetAudience: 'Solo videographers',
  voiceAndTone: 'Direct, tactical, zero-fluff',
  contentPillars: ['Lighting', 'Lenses'],
  channelPulseHighlights: [],
  missingBusinessFields: [],
  contentOutputLanguage: 'English',
  tabooWords: ['game-changer', 'unlock'],
  savedCtas: ['DM "LIGHT": Send my 3-light setup PDF'],
  gearSummary: 'Sony FX3 · 24-70mm GM II',
  lightingStyle: 'Moody tungsten contrast',
};

test('buildQuickStorySources gathers Scripts, Carousels, Notes, DM Inbox Reels, and Paste Text with stripped Markdown titles', () => {
  const sources = buildQuickStorySources({
    scripts: MOCK_SCRIPTS,
    carouselDecks: MOCK_CAROUSELS,
    ideaNotes: MOCK_NOTES,
    dmInboxItems: [
      {
        id: 'dm-1',
        status: 'ready',
        source_url: 'https://instagram.com/reel/abc',
        sender_note: 'Check this hook pacing',
        tailored_concepts_json: [{ title: '**Fast Cut** Reel Teardown', openingHook: 'Stop doing this' }],
      },
    ],
  });

  assert.equal(sources.length, 5);
  assert.equal(sources[0].id, 'script:script-1');
  assert.equal(sources[0].title, 'Why Most Creators Fail Lighting');
  assert.equal(sources[1].id, 'carousel:deck-9');
  assert.equal(sources[1].title, '5 Lighting Mistakes');
  assert.equal(sources[2].id, 'note:note-7');
  assert.equal(sources[2].title, 'Quick lens test note');
  assert.equal(sources[3].id, 'dm:dm-1');
  assert.equal(sources[3].title, 'Fast Cut Reel Teardown');
  assert.equal(sources[4].id, 'paste');
});

test('resolveDefaultQuickStorySourceId auto-detects active Script in Script Studio and active Carousel in Carousels', () => {
  const sources = buildQuickStorySources({
    scripts: MOCK_SCRIPTS,
    carouselDecks: MOCK_CAROUSELS,
    ideaNotes: MOCK_NOTES,
  });

  const fromStudio = resolveDefaultQuickStorySourceId({
    sources,
    activeSection: 'studio',
    studioSubTab: 'scripts',
    studioScriptsMode: 'scripts',
    activeScriptId: 'script-1',
    activeCarouselDeckId: 'deck-9',
  });
  assert.equal(fromStudio, 'script:script-1');

  const fromCarousels = resolveDefaultQuickStorySourceId({
    sources,
    activeSection: 'studio',
    studioSubTab: 'carousels',
    activeScriptId: 'script-1',
    activeCarouselDeckId: 'deck-9',
  });
  assert.equal(fromCarousels, 'carousel:deck-9');

  const fromDiscover = resolveDefaultQuickStorySourceId({
    sources,
    activeSection: 'discover',
    activeScriptId: 'script-1',
    activeCarouselDeckId: 'deck-9',
  });
  assert.equal(fromDiscover, 'script:script-1');
});

test('buildQuickStoryToolkitRequest injects Creator DNA, frameCount, angle, and savedCtas cleanly even with blank daily input', () => {
  const req = buildQuickStoryToolkitRequest({
    tab: 'daily',
    frameCount: 5,
    angleId: 'soft-cta-offer',
    dailyUpdateInput: '',
    purposeId: 'tease-upcoming',
    selectedSource: null,
    pastedText: '',
    creatorDna: MOCK_DNA,
    variationNonce: 123,
  });

  assert.equal(req.mode, 'ig-stories');
  assert.equal(req.payload.frameCount, 5);
  assert.equal(req.payload.sequenceCount, 1);
  assert.equal(req.payload.angle, 'Soft CTA / Offer');
  assert.equal(req.forceRefresh, true);
  assert.ok(String(req.payload.scriptContext).includes('DM "LIGHT"'));
  const dna = req.payload.creatorDnaContext as Record<string, unknown>;
  assert.equal(dna.brandName, 'Cinematrix Lab');
  assert.equal(dna.contentOutputLanguage, 'English');
  assert.deepEqual(dna.tabooWords, ['game-changer', 'unlock']);
});

test('normalizeQuickStorySequence strips raw Markdown and enforces requested frameCount', () => {
  const seq = normalizeQuickStorySequence(
    [
      {
        id: 'seq-1',
        title: '### **Raw Studio Update**',
        vibe: '**BTS Casual**',
        frames: [
          {
            frameNumber: 1,
            frameType: '**Raw BTS photo**',
            visualOrClip: '- Desk setup at *sunset*',
            onScreenOrSpoken: '### Testing a **tiny 30W light** today',
            optionalSticker: '`Poll: Soft / Harsh`',
          },
          {
            frameNumber: 2,
            frameType: 'Selfie clip',
            visualOrClip: 'Walking to window',
            onScreenOrSpoken: 'Here is why window angle wins',
            optionalSticker: '',
          },
          {
            frameNumber: 3,
            frameType: 'Text-on-dark-photo',
            visualOrClip: 'Black lens cap shot',
            onScreenOrSpoken: 'Drop LIGHT if you want the breakdown',
            optionalSticker: 'Question Box: What gear?',
          },
          {
            frameNumber: 4,
            frameType: 'Extra',
            visualOrClip: 'Extra',
            onScreenOrSpoken: 'Should be trimmed when frameCount is 3',
            optionalSticker: '',
          },
        ],
      },
    ],
    3
  );

  assert.ok(seq);
  assert.equal(seq.title, 'Raw Studio Update');
  assert.equal(seq.vibe, 'BTS Casual');
  assert.equal(seq.frames.length, 3);
  assert.equal(seq.frames[0].frameRole, 'Raw BTS photo');
  assert.equal(seq.frames[0].onScreenText, 'Testing a tiny 30W light today');
  assert.equal(seq.frames[0].interactiveSticker, 'Poll: Soft / Harsh');
  assert.ok(!formatAllQuickStoryFramesClipboard(seq).includes('###'));
  assert.ok(!formatSingleQuickStoryFrameClipboard(seq.frames[0]).includes('**'));
});

test('buildQuickStoryNotePayload and buildQuickStoryCalendarTaskPayload produce local-date task and note payloads', () => {
  const seq = normalizeQuickStorySequence(
    [
      {
        id: 's1',
        title: 'Quick Test',
        vibe: 'BTS',
        frames: [
          {
            frameNumber: 1,
            frameType: 'BTS Photo',
            visualOrClip: 'Camera rig',
            onScreenOrSpoken: 'Testing audio sync',
            optionalSticker: 'Poll: Wired / Wireless',
          },
        ],
      },
    ],
    3
  )!;

  const note = buildQuickStoryNotePayload(seq, 'Daily Story Sparks · Behind the Scenes');
  assert.equal(note.category, 'hook');
  assert.equal(note.remindAt, null);
  assert.ok(note.title.includes('Quick Test'));
  assert.ok(note.content.includes('Frame 01 — BTS Photo'));

  const fixedDate = new Date(2026, 3, 12, 23, 30, 0); // local 11:30 PM -> would shift UTC day if using toISOString()
  const task = buildQuickStoryCalendarTaskPayload(seq, fixedDate);
  assert.equal(task.dateKey, toLocalDateKey(fixedDate));
  assert.equal(task.dateKey, '2026-04-12');
  assert.equal(task.category, 'post');
  assert.equal(task.priority, 'normal');
});
