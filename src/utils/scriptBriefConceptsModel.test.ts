import test from 'node:test';
import assert from 'node:assert/strict';
import {
  containsBannedConceptBoilerplate,
  formatSelectedConceptPromptBlock,
  normalizeBriefScriptConcepts,
  sanitizeAvoidConceptTitles,
} from './scriptBriefConceptsModel.ts';
import type { BriefScriptConcept } from '../types/scriptBrief.ts';

test('normalizeBriefScriptConcepts accepts 3 distinct concrete concepts and preserves fields', () => {
  const result = normalizeBriefScriptConcepts([
    {
      id: 'c1',
      angleTag: 'Contrarian Breakdown',
      title: 'Why 24fps Alone Never Makes Travel Footage Look Cinematic',
      premise: 'Shows side-by-side raw daylight clips where lens movement and contrast beat frame rate every time.',
      openingHook: 'Everyone locks 24fps and wonders why their street reel still looks like a phone ad.',
      beatOutline: [
        'Show flat 24fps clip next to a graded moving frame',
        'Break down the 2 lighting angles that actually create depth',
        'Reveal the 10-second handheld move that holds attention',
      ],
      whyItWorks: 'Matches your camera-first visual proof style without generic filmmaking jargon.',
      visualHookIdea: 'Split-screen raw flat clip vs high-contrast alley tracking shot.',
    },
    {
      id: 'c2',
      angleTag: 'Behind-the-Scenes Proof',
      title: 'Shooting One Neon Alley in 12 Minutes Before Rain Ruins the Lens',
      premise: 'Walks viewers through three real camera placements in one location to prove you do not need ten spots.',
      openingHook: 'I had twelve minutes before the rain hit — here are the only three shots I grabbed.',
      beatOutline: [
        'Start on the rain hitting the lens hood as the timer starts',
        'Show wide reflection, tight foreground silhouette, and motion whip',
        'Play the final 8-second edited sequence back-to-back',
      ],
      whyItWorks: 'Creates built-in urgency and lets your visual editing speak for itself.',
    },
    {
      id: 'c3',
      angleTag: 'Story-Driven Shift',
      title: 'The Morning Gym Routine That Fixed My Burnout on Travel Shoots',
      premise: 'Connects a 6am training session in a new city to sharper focus behind the camera all afternoon.',
      openingHook: 'My best travel footage never starts with a camera — it starts at 6am under fluorescent gym lights.',
      beatOutline: [
        'Cut from heavy morning set straight to sunrise street walk',
        'Explain why physical momentum kills creative hesitation',
        'End on the final sunset frame captured with zero second-guessing',
      ],
      whyItWorks: 'Blends fitness discipline and travel cinematography naturally into one authentic narrative.',
    },
  ]);

  assert.equal(result.concepts.length, 3);
  assert.equal(result.rejectedReasons.length, 0);
  assert.equal(result.concepts[0].angleTag, 'Contrarian Breakdown');
  assert.equal(result.concepts[0].visualHookIdea, 'Split-screen raw flat clip vs high-contrast alley tracking shot.');
  assert.equal(result.concepts[2].beatOutline.length, 3);
});

test('normalizeBriefScriptConcepts rejects Mad-Libs boilerplate, concatenated niche dumps, handle leaks, taboo words, and duplicates', () => {
  const result = normalizeBriefScriptConcepts(
    [
      {
        title: 'Adapt "vs 1986 HK" for Cinematic Filmmaking + Visual Storytelling + Travel Videography',
        premise: 'Most people in Cinematic Filmmaking + Visual Storytelling + Travel Videography miss this one 3-second shift.',
        openingHook: 'Stop copying generic Cinematic Filmmaking + Visual Storytelling + Travel Videography advice.',
        beatOutline: ['Beat 1', 'Beat 2', 'Beat 3'],
      },
      {
        title: 'Copying @yantastic Transition Trick',
        premise: 'Breaks down how @yantastic frames neon street cuts in 35 seconds.',
        openingHook: 'Here is how @yantastic hooks viewers in three seconds.',
        beatOutline: ['Beat 1', 'Beat 2'],
      },
      {
        title: 'My Secret Hustle Lighting Trick',
        premise: 'Shows how to build fast mood lighting with one bounce card.',
        openingHook: 'Use this hustle trick on your next night shoot.',
        beatOutline: ['Beat 1', 'Beat 2'],
      },
      {
        title: 'One Pocket Light vs Streetlight: Night Portrait Test',
        premise: 'Compares raw streetlight ambient exposure against a single warm pocket LED at 35mm.',
        openingHook: 'Turn off your giant key light — this one pocket LED looks ten times more cinematic.',
        beatOutline: ['Show flat streetlight frame', 'Click on warm edge light', 'Reveal final graded portrait'],
        whyItWorks: 'Concrete visual comparison ideal for solo shooters.',
      },
      {
        title: 'One Pocket Light vs Streetlight: Night Portrait Test',
        premise: 'Duplicate title should be rejected automatically.',
        openingHook: 'Different hook but duplicate title.',
        beatOutline: ['Step 1', 'Step 2'],
      },
    ],
    {
      referenceCreatorHandle: '@yantastic',
      tabooWords: ['hustle'],
    }
  );

  assert.equal(result.concepts.length, 1);
  assert.equal(result.concepts[0].title, 'One Pocket Light vs Streetlight: Night Portrait Test');
  assert.equal(result.rejectedReasons.length, 4);
});

test('containsBannedConceptBoilerplate detects multi-niche concatenations and clichés', () => {
  assert.equal(
    containsBannedConceptBoilerplate('Cinematic Filmmaking + Visual Storytelling + Travel Videography + Fitness'),
    true
  );
  assert.equal(
    containsBannedConceptBoilerplate("In today's fast-paced world, lighting matters."),
    true
  );
  assert.equal(
    containsBannedConceptBoilerplate('Shoot one street corner three ways using only natural window light.'),
    false
  );
});

test('formatSelectedConceptPromptBlock builds a locked concept directive with beats and refinement note', () => {
  const concept: BriefScriptConcept = {
    id: 'concept-2',
    angleTag: 'Behind-the-Scenes Proof',
    title: '3 Shots in 12 Minutes Before the Rain Hits',
    premise: 'Proves constraints beat overplanning by showing three rapid frames in one alley.',
    openingHook: 'Twelve minutes before rain ruined my lens — here are the only three shots I kept.',
    beatOutline: [
      'Rain hits lens hood while timer starts',
      'Show 3 framing shifts in one alley',
      'Play final 8-second cut at full energy',
    ],
    whyItWorks: 'Built-in visual urgency fits high-retention reels.',
    visualHookIdea: 'Close-up water droplets hitting the matte box.',
  };

  const block = formatSelectedConceptPromptBlock(concept, 'Keep the ending super crisp with a loop back to the rain.');
  assert.match(block, /LOCKED CHOSEN SCRIPT CONCEPT/);
  assert.match(block, /3 Shots in 12 Minutes Before the Rain Hits/);
  assert.match(block, /Twelve minutes before rain ruined my lens/);
  assert.match(block, /1\. Rain hits lens hood while timer starts/);
  assert.match(block, /Creator Final Tweak Request.*loop back to the rain/);
});

test('sanitizeAvoidConceptTitles deduplicates and caps previous concept titles', () => {
  const titles = sanitizeAvoidConceptTitles([
    '  Idea One  ',
    'idea one',
    '',
    'Idea Two',
    'Idea Three',
  ]);
  assert.deepEqual(titles, ['Idea One', 'Idea Two', 'Idea Three']);
});

test('normalizeBriefScriptConcepts tolerates markdown fences, wrapped ideas payloads, snake_case fields, and string beat outlines', () => {
  const fenced = '```json\n' + JSON.stringify({
    data: {
      ideas: [
        {
          angle_tag: 'Contrarian Proof',
          concept_title: 'Why 24fps Looks Soft Without Shutter Control',
          core_premise: 'Shows side-by-side 180-degree shutter footage versus auto shutter on a bright street.',
          opening_hook: 'Your 4K camera looks like a phone because of one hidden setting.',
          beat_outline: '1. Show jittery street clip\n2. Lock 1/50 shutter with ND filter\n3. Reveal final cinematic motion blur',
          why_it_works: 'Visual side-by-side comparison hooks camera creators immediately.',
        },
      ],
    },
  }) + '\n```';

  const result = normalizeBriefScriptConcepts(fenced);
  assert.equal(result.concepts.length, 1);
  assert.equal(result.concepts[0].title, 'Why 24fps Looks Soft Without Shutter Control');
  assert.equal(result.concepts[0].angleTag, 'Contrarian Proof');
  assert.equal(result.concepts[0].beatOutline.length, 3);
});
