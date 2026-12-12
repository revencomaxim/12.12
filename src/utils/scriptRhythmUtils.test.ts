import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  ALL_LIBRARY_RHYTHM_PHRASES,
  MAX_RHYTHM_BEAT_WORDS,
  RHYTHM_BEAT_LIBRARY,
  buildRhythmPassSystemInstruction,
  buildRhythmPassUserPrompt,
  countRhythmWords,
  detectShortRhythmPunchInCandidates,
  sanitizeAndValidateRhythmPassResult,
  segmentTextWithRhythmHighlights,
  type RhythmBeatInput,
} from './scriptRhythmUtils.ts';
import {
  assembleGravityEditPrompt,
  computeGravityScriptSignature,
} from './gravityPromptUtils.ts';
import type { ScriptBlueprint } from '../types/script.ts';

describe('Categorized Rhythm Beat Library & Context-First System Prompt', () => {
  it('embeds all 6 categories and every required phrase directly in the system prompt', () => {
    const sys = buildRhythmPassSystemInstruction();

    assert.equal(RHYTHM_BEAT_LIBRARY.length, 6);
    const expectedCategories = [
      'Curiosity & Open Loops',
      'Friction, Twist & Tension',
      'Pivot & Explanation',
      'Visual Proof & Comparison',
      'Momentum & Escalation',
      'Payoff & Punchline',
    ];
    for (const cat of expectedCategories) {
      assert.ok(sys.includes(cat), `Missing category in system instruction: ${cat}`);
    }

    for (const phrase of ALL_LIBRARY_RHYTHM_PHRASES) {
      assert.ok(sys.includes(`"${phrase}"`), `Missing phrase in system instruction: ${phrase}`);
      const words = countRhythmWords(phrase);
      assert.ok(
        words >= 1 && words <= MAX_RHYTHM_BEAT_WORDS,
        `Library phrase "${phrase}" exceeded ${MAX_RHYTHM_BEAT_WORDS} words (${words})`
      );
    }

    // Context-First Analysis Rules & topic-specific micro-beat examples
    assert.ok(sys.includes('setup -> twist'));
    assert.ok(sys.includes('problem -> solution'));
    assert.ok(sys.includes('claim -> visual proof'));
    assert.ok(sys.includes('explanation -> escalation'));
    assert.ok(sys.includes('demo -> payoff'));
    assert.ok(sys.includes('Kill the overhead light.'));
    assert.ok(sys.includes('Drop the exposure.'));
    assert.ok(sys.includes('Two lights. Zero clutter.'));
    assert.ok(sys.includes('112%–118%'));
  });

  it('builds a word-count-bounded user prompt preserving technical facts', () => {
    const beats: RhythmBeatInput[] = [
      {
        id: 'b1',
        timeSegment: '0:00 - 0:08',
        section: 'Hook',
        spokenScript:
          'Most creators shoot at 5600K with overhead LEDs turned on and wonder why skin tones look muddy.',
      },
      {
        id: 'b2',
        timeSegment: '0:08 - 0:18',
        section: 'Fix',
        spokenScript:
          'Turn off the ceiling fixture and place one softbox at 45 degrees so shadows sculpt your face cleanly.',
      },
    ];
    const prompt = buildRhythmPassUserPrompt({
      title: 'Fix Flat Indoor Lighting',
      targetDurationSeconds: 40,
      beats,
    });
    assert.ok(prompt.includes('Fix Flat Indoor Lighting'));
    assert.ok(prompt.includes('5600K'));
    assert.ok(prompt.includes('45 degrees'));
    assert.ok(prompt.includes('beatId: "b1"'));
    assert.ok(prompt.includes('beatId: "b2"'));
  });
});

describe('sanitizeAndValidateRhythmPassResult guardrails', () => {
  const originalBeats: RhythmBeatInput[] = [
    {
      id: 'b1',
      timeSegment: '0:00 - 0:08',
      section: 'Hook',
      spokenScript:
        'Most creators put their key light directly in front of their face at 5600K and wonder why footage looks flat.',
    },
    {
      id: 'b2',
      timeSegment: '0:08 - 0:18',
      section: 'Fix',
      spokenScript:
        'Move that single softbox 45 degrees off-axis and cut the overhead lamp so the shadow side drops by 2 stops.',
    },
    {
      id: 'b3',
      timeSegment: '0:18 - 0:26',
      section: 'Proof',
      spokenScript:
        'Look at the before and after frame side by side once the background separates cleanly.',
    },
  ];

  it('enforces <=5-word cap, zero duplicates across script, no back-to-back stacking, and accepts topic micro-beats', () => {
    const result = sanitizeAndValidateRhythmPassResult({
      originalBeats,
      modelBeats: [
        {
          beatId: 'b1',
          beatIndex: 0,
          spokenScript:
            "Most creators put their key light directly in front of their face at 5600K. That's the trap. It makes footage look completely flat.",
          injectedPhrases: [
            {
              phrase: "That's the trap.",
              category: 'Friction, Twist & Tension',
              transitionType: 'setup -> twist',
            },
            {
              // Exceeds 5 words — must be rejected
              phrase: 'This phrase definitely has more than five words.',
              category: 'Pivot & Explanation',
            },
          ],
        },
        {
          beatId: 'b2',
          beatIndex: 1,
          spokenScript:
            "Kill the overhead light. That's the trap. Move that single softbox 45 degrees off-axis and cut the overhead lamp so the shadow side drops by 2 stops.",
          injectedPhrases: [
            {
              phrase: 'Kill the overhead light.',
              category: 'Topic-Specific Micro-Beat',
              transitionType: 'problem -> solution',
            },
            {
              // Duplicate from Beat 1 — must be rejected and stripped!
              phrase: "That's the trap.",
              category: 'Friction, Twist & Tension',
            },
          ],
        },
        {
          beatId: 'b3',
          beatIndex: 2,
          spokenScript:
            'Look at the frame. Night and day. Compare the before and after side by side once the background separates cleanly.',
          injectedPhrases: [
            {
              phrase: 'Look at the frame.',
              category: 'Visual Proof & Comparison',
              transitionType: 'claim -> visual proof',
            },
            {
              // Stacked directly back-to-back with "Look at the frame." — must be rejected and stripped!
              phrase: 'Night and day.',
              category: 'Visual Proof & Comparison',
            },
          ],
        },
      ],
    });

    assert.equal(result.beats[0].injectedPhrases.length, 1);
    assert.equal(result.beats[0].injectedPhrases[0].phrase, "That's the trap.");
    assert.equal(result.beats[0].injectedPhrases[0].category, 'Friction, Twist & Tension');

    // Beat 2 keeps topic micro-beat and strips duplicate "That's the trap."
    assert.equal(result.beats[1].injectedPhrases.length, 1);
    assert.equal(result.beats[1].injectedPhrases[0].phrase, 'Kill the overhead light.');
    assert.equal(result.beats[1].injectedPhrases[0].category, 'Topic-Specific Micro-Beat');
    assert.ok(!result.beats[1].spokenScript.includes("That's the trap."));

    // Beat 3 keeps first short beat and strips back-to-back stacked "Night and day."
    assert.equal(result.beats[2].injectedPhrases.length, 1);
    assert.equal(result.beats[2].injectedPhrases[0].phrase, 'Look at the frame.');
    assert.ok(!result.beats[2].spokenScript.includes('Night and day.'));
  });

  it('protects core technical numbers by reverting a beat if Gemini drops a critical number', () => {
    const result = sanitizeAndValidateRhythmPassResult({
      originalBeats: [originalBeats[1]],
      modelBeats: [
        {
          beatId: 'b2',
          beatIndex: 0,
          // Dropped "45" and "2 stops"!
          spokenScript: "Here's the fix. Move that softbox off-axis and cut the overhead lamp.",
          injectedPhrases: [{ phrase: "Here's the fix.", category: 'Pivot & Explanation' }],
        },
      ],
    });

    assert.equal(result.beats[0].changed, false);
    assert.equal(result.beats[0].spokenScript, originalBeats[1].spokenScript);
    assert.equal(result.beats[0].injectedPhrases.length, 0);
  });
});

describe('Inline Highlights & DaVinci Resolve Gravity Edit Prompt Live Sync', () => {
  it('segments text accurately for inline rhythm phrase highlights', () => {
    const segments = segmentTextWithRhythmHighlights(
      "Your footage looks flat. Here's why. Overhead light kills contrast.",
      [{ phrase: "Here's why.", category: 'Pivot & Explanation' }]
    );
    assert.equal(segments.length, 3);
    assert.equal(segments[0].highlighted, false);
    assert.equal(segments[1].highlighted, true);
    assert.equal(segments[1].text, "Here's why.");
    assert.equal(segments[2].highlighted, false);
  });

  it('syncs updated spoken lines and 112%-118% rhythm punch-in cues directly into Gravity Edit Prompt', () => {
    const baseScript: Pick<
      ScriptBlueprint,
      'title' | 'timeline' | 'productionFormat' | 'targetLength' | 'gravitySession' | 'gravityAiCutNotes'
    > = {
      title: 'Fix Flat Lighting',
      targetLength: '~40 seconds',
      productionFormat: 'talking_head',
      timeline: [
        {
          id: 'b1',
          timeSegment: '0:00 - 0:10',
          section: 'Hook',
          visualCue: 'Close-up in studio',
          onScreenText: 'Stop flat lighting',
          spokenScript: 'Your indoor footage looks like a webcam because the ceiling light is on.',
        },
      ],
    };

    const sigBefore = computeGravityScriptSignature(baseScript);

    const updatedScript = {
      ...baseScript,
      timeline: [
        {
          ...baseScript.timeline[0],
          spokenScript:
            "Your indoor footage looks like a webcam. Kill the overhead light. Instant contrast without buying gear.",
          rhythmPhrases: ['Kill the overhead light.'],
        },
      ],
    };

    const sigAfter = computeGravityScriptSignature(updatedScript);
    assert.notEqual(sigBefore, sigAfter);

    const assembled = assembleGravityEditPrompt({ script: updatedScript });
    assert.ok(assembled.includes('Kill the overhead light.'));
    assert.ok(assembled.includes('# RHYTHM BEAT PUNCH-IN CUES (112%–118%)'));
    assert.ok(assembled.includes('Beat 1 (Hook):'));

    const candidates = detectShortRhythmPunchInCandidates(
      updatedScript.timeline[0].spokenScript,
      updatedScript.timeline[0].rhythmPhrases
    );
    assert.ok(candidates.includes('Kill the overhead light.'));
  });
});
