import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_CREATOR_PERSONALIZATION } from '../types/creatorPersonalization';
import { DEFAULT_STYLE_DNA } from '../data/referenceScripts';
import { buildPersonalizedStyleDNA, buildGearAwareFramingSummary } from './onboardingUtils';
import {
  buildLocalVoiceDnaFallbackFromText,
  buildVoiceDnaPrompt,
  sanitizeVoiceDnaProfile,
} from './voiceDnaUtils';
import {
  assembleGravityEditPrompt,
  getDefaultGravityMasterPromptForNle,
  parseGravityPromptSections,
  supportsFcpxmlExport,
} from './gravityPromptUtils';
import {
  analyzeScriptPacing,
  applyDirectorPolishTimelineUpdates,
  stripStageDirectionsFromSpoken,
} from './scriptUtils';
import { formatCaptionForInstagram } from './captionUtils';
import {
  createBlankProductionBoard,
  createStoryboardFromScript,
  inferCameraMoveFromCue,
  resolveStoryboardGearDefaults,
} from './storyboardUtils';
import { CAROUSEL_FRAMEWORKS, createBlankCarouselDeck } from './carouselUtils';
import { getPlatformSpacingButtonLabel } from './repurposePackagingUtils';
import { canSaveQuickNote, deriveNoteTitle } from './notesUtils';
import type { ScriptBlueprint } from '../types/script';

function buildFlowerShopScript(): ScriptBlueprint {
  const now = '2026-12-14T10:00:00.000Z';
  return {
    id: 'script-floral-1',
    dayNumber: 1,
    seriesTotal: 10,
    title: 'How to Keep Peonies Fresh for 10 Days',
    subtitle: 'Simple Stem Cut Routine',
    category: 'Floral Care',
    targetLength: '~35 seconds',
    goal: 'Teach home flower lovers 3 gentle steps to double bouquet vase life.',
    studioSetup: {
      framingAndLighting: 'Bright window light over tabletop flower bench.',
      bRollNeeded: 'Overhead clip of diagonal stem cut and cool water refill.',
    },
    timeline: [
      {
        id: 'b1',
        timeSegment: '0:00 – 0:05',
        section: 'Opening Hook',
        visualCue: 'Close-up holding fresh blush peonies over ceramic vase',
        onScreenText: 'DOUBLE YOUR BOUQUET LIFE',
        spokenScript: 'Your peonies wilt in three days because of one easy vase mistake.',
      },
      {
        id: 'b2',
        timeSegment: '0:05 – 0:15',
        section: 'Step 1',
        visualCue: 'Hands trimming stems at 45 degrees with clean shears',
        onScreenText: '1. CLEAN 45° CUT',
        spokenScript: 'First, trim one inch off every stem at a sharp forty-five degree angle.',
      },
      {
        id: 'b3',
        timeSegment: '0:15 – 0:25',
        section: 'Step 2',
        visualCue: 'Stripping lower leaves below waterline',
        onScreenText: '2. STRIP LOWER LEAVES',
        spokenScript: 'Second, strip every leaf that would sit below the water line.',
      },
      {
        id: 'b4',
        timeSegment: '0:25 – 0:35',
        section: 'Closing Tip',
        visualCue: 'Placing finished vase by indirect daylight window',
        onScreenText: 'SAVE THIS TIP',
        spokenScript: 'Refresh the water every two days and save this guide for your next bouquet.',
      },
    ],
    caption: '',
    createdAt: now,
    updatedAt: now,
  };
}

test('Pass 3 Area 1: DEFAULT_CREATOR_PERSONALIZATION is neutral and free of filmmaking/DaVinci defaults', () => {
  assert.equal(DEFAULT_CREATOR_PERSONALIZATION.gearFormat.lightingStyle, '');
  assert.equal(DEFAULT_CREATOR_PERSONALIZATION.gearFormat.editingSoftware, 'Other');
  assert.equal(DEFAULT_CREATOR_PERSONALIZATION.gearFormat.defaultAudioFormat, 'm4a');
  assert.equal(DEFAULT_CREATOR_PERSONALIZATION.gearFormat.cameraBody, '');
  assert.equal(DEFAULT_CREATOR_PERSONALIZATION.gearFormat.primaryLens, '');
});

test('Pass 3 Area 1: Voice DNA fallback marks text-only paste as estimated rather than claiming measured 135 WPM', () => {
  const pasted =
    'Welcome back to the flower studio. Today we are conditioning spring peonies so they open slowly and last all week on your kitchen table.';
  const profile = buildLocalVoiceDnaFallbackFromText(pasted);
  assert.equal(profile.wpmSource, 'estimated');

  const sanitized = sanitizeVoiceDnaProfile(profile);
  assert.equal(sanitized?.wpmSource, 'estimated');

  const prompt = buildVoiceDnaPrompt(sanitized);
  assert.ok(!prompt.includes('Target ~135 WPM'), 'Text-only Voice DNA prompt must not claim measured 135 WPM');
  assert.match(prompt, /not measured from audio/i);
});

test('Pass 3 Area 2: Built-in Base Reference Blueprint is purely structural and free of creator-specific gear/taboo leaks', () => {
  const combined = JSON.stringify(DEFAULT_STYLE_DNA);
  assert.doesNotMatch(
    combined,
    /lapel mic|warm practical bulb|cool key light|editing monitor|davinci|sony fx3|contrarian|secret sauce/i
  );
  assert.ok(DEFAULT_STYLE_DNA.hookPattern.length > 10);
  assert.ok(DEFAULT_STYLE_DNA.pacingFormula.length > 10);
});

test('Pass 3 Area 2: buildPersonalizedStyleDNA keeps Location & Framing distinct from Visual Aesthetic', () => {
  const style = buildPersonalizedStyleDNA(
    {
      niche: 'Botanical Floristry & Bouquet Styling',
      brandVoiceStyle: 'Warm, encouraging, instructional',
      brandIdentity: {
        visualVibe: 'Airy linen surfaces, soft natural daylight, warm pastel blooms',
        toneOfVoice: 'Warm, encouraging, instructional',
      },
      aiContext: {
        nicheLabel: 'Botanical Floristry & Bouquet Styling',
        nichePresetId: 'custom',
        creatorHandle: '@petalandstem',
        businessTypeLabel: 'Independent Flower Studio',
        audienceSummary: 'Home flower lovers',
        voiceDnaSummary: 'Warm, encouraging, instructional',
        visualFramingGuidance: 'Airy linen surfaces, soft natural daylight, warm pastel blooms',
        retentionRule: 'Keep the demonstration crisp and visual.',
        ctaPlaybook: 'Invite viewers to save for their next bouquet.',
        primaryGoalLabel: 'Grow audience',
        bottleneckLabel: 'Consistency',
        viralHookAngles: [],
        contentPillars: [],
        ctaPatterns: [],
        compiledAt: '2026-12-14T10:00:00.000Z',
      },
    } as unknown as Parameters<typeof buildPersonalizedStyleDNA>[0],
    {
      cameraBody: 'iPhone 15 Pro on tabletop tripod',
      lightingStyle: 'Soft natural window daylight',
    }
  );

  assert.notEqual(style.defaultFraming.trim(), style.visualSignature.trim());
  assert.match(style.defaultFraming, /iPhone 15 Pro/i);
  assert.match(style.visualSignature, /Airy linen surfaces/i);

  const phoneFraming = buildGearAwareFramingSummary({
    cameraBody: 'iPhone 15 Pro',
    lightingStyle: 'Window daylight',
  });
  assert.match(phoneFraming, /iPhone 15 Pro/);
  assert.doesNotMatch(phoneFraming, /Sony FX3|24mm|35mm|50mm/i);
});

test('Pass 3 Area 4: Gravity Edit Prompt & .fcpxml export are strictly NLE-gated and render clean sections without raw Markdown', () => {
  assert.equal(supportsFcpxmlExport('Other'), false);
  assert.equal(supportsFcpxmlExport('CapCut'), false);
  assert.equal(supportsFcpxmlExport(''), false);
  assert.equal(supportsFcpxmlExport(undefined), false);
  assert.equal(supportsFcpxmlExport('DaVinci Resolve'), true);
  assert.equal(supportsFcpxmlExport('Final Cut Pro'), true);
  assert.equal(supportsFcpxmlExport('Premiere Pro'), true);

  const genericMaster = getDefaultGravityMasterPromptForNle('Other');
  assert.doesNotMatch(genericMaster, /davinci|fairlight|voice isolation|automatically open/i);

  const capcutMaster = getDefaultGravityMasterPromptForNle('CapCut');
  assert.match(capcutMaster, /CapCut/i);
  assert.doesNotMatch(capcutMaster, /davinci|fairlight|voice isolation/i);

  const resolveMaster = getDefaultGravityMasterPromptForNle('DaVinci Resolve');
  assert.match(resolveMaster, /davinci/i);

  const script = buildFlowerShopScript();
  const mergedGeneric = assembleGravityEditPrompt({
    script,
    effectiveTotalSeconds: 35,
    editingSoftware: 'Other',
  });
  assert.doesNotMatch(mergedGeneric, /davinci|fairlight|voice isolation/i);
  assert.match(mergedGeneric, /peonies/i);

  const sections = parseGravityPromptSections(mergedGeneric);
  assert.ok(sections.length >= 2);
  for (const section of sections) {
    assert.ok(!section.title.includes('#'), 'Section heading should strip raw markdown #');
    for (const line of section.items) {
      assert.ok(!line.includes('**'), 'Preview lines should strip raw markdown **');
      assert.ok(!line.startsWith('---'), 'Preview lines should strip raw markdown dividers');
    }
  }
});

test('Pass 3 Area 4: Director Polish keeps spokenScript pure spoken dialogue for Gravity Prompt and Visual Pace Indicator', () => {
  assert.equal(
    stripStageDirectionsFromSpoken('[Warm smile, slow lean-in] Trim every stem at forty-five degrees. (pause 0.5s)'),
    'Trim every stem at forty-five degrees.'
  );

  const script = buildFlowerShopScript();
  const polishedTimeline = applyDirectorPolishTimelineUpdates(
    script.timeline,
    [
      {
        beatIndex: 0,
        visualCue: 'Close-up on peonies in bright window light',
        spokenScript: '[Warm voice, slow lean in] Your peonies wilt fast because of one simple vase mistake.',
        onScreenText: 'KEEP PEONIES FRESH',
      },
      {
        beatIndex: 1,
        visualCue: 'Trimming stems at 45 degrees',
        spokenScript: '(Gentle pace) Always snip one inch off at a clean diagonal angle.',
      },
    ],
    'talking_head'
  );

  assert.equal(
    polishedTimeline[0].spokenScript,
    'Your peonies wilt fast because of one simple vase mistake.'
  );
  assert.equal(
    polishedTimeline[1].spokenScript,
    'Always snip one inch off at a clean diagonal angle.'
  );

  const polishedScript: ScriptBlueprint = { ...script, timeline: polishedTimeline };
  const pace = analyzeScriptPacing(polishedScript);
  assert.ok(pace.totalWords >= 30, 'Visual Pace Indicator must still read spoken dialogue after Director Polish');
  assert.ok(pace.totalEstimatedSeconds >= 10);

  const editGuide = assembleGravityEditPrompt({
    script: polishedScript,
    effectiveTotalSeconds: pace.totalEstimatedSeconds,
    editingSoftware: 'Other',
  });
  assert.match(editGuide, /Your peonies wilt fast because of one simple vase mistake/);
  assert.doesNotMatch(editGuide, /\[Warm voice/i);
});

test('Pass 3 Area 4: Build from Beats caption formatter avoids cinema emojis and next-shoot CTA on non-filmmaking scripts', () => {
  const formatted = formatCaptionForInstagram(
    'How to Keep Peonies Fresh for 10 Days\nTrim stems at a 45 degree angle.\nStrip leaves below the waterline.\nRefresh cool water every two days.',
    {
      fallbackTitle: 'How to Keep Peonies Fresh for 10 Days',
      style: 'cinematic',
      fallbackCta: 'Follow @petalandstem for daily flower care guides.',
    }
  );

  assert.ok(!formatted.includes('🎬'), 'Non-filmmaking caption must not inject 🎬');
  assert.ok(!formatted.includes('🎥'), 'Non-filmmaking caption must not inject 🎥');
  assert.doesNotMatch(formatted, /next shoot/i);
  assert.match(formatted, /@petalandstem/);
});

test('Pass 3 Area 5: Storyboard uses phone-safe defaults when phone/fixed or unset gear is configured', () => {
  const phoneGear = {
    cameraBody: 'iPhone 15 Pro on tabletop tripod',
    primaryLens: '',
    lightingStyle: 'Natural window light',
    editingSoftware: 'Other' as const,
  };
  const defaults = resolveStoryboardGearDefaults(phoneGear);
  assert.equal(defaults.isPhoneOrStatic, true);
  assert.equal(defaults.defaultLensLabel, '1x Phone');
  assert.equal(defaults.defaultLensMm, undefined);
  assert.equal(defaults.defaultCameraMove, 'Static');

  // Slider move cue on a phone/tripod setup should map to Handheld, never Slide
  assert.equal(inferCameraMoveFromCue('Slow slider pan across table', phoneGear), 'Handheld');

  const board = createStoryboardFromScript(buildFlowerShopScript(), undefined, phoneGear);
  const setupCard = board.canvasItems.find((i) => i.lane === 'setup');
  assert.equal(setupCard?.lensMm, '1x Phone');
  assert.doesNotMatch(JSON.stringify(board), /\b(24mm|28mm|35mm|50mm)\b/);

  const blankBoard = createBlankProductionBoard('Peony Care Video', undefined, {
    cameraBody: '',
    primaryLens: '',
    lightingStyle: '',
  });
  assert.doesNotMatch(JSON.stringify(blankBoard), /\b(24mm|28mm|35mm|50mm)\b/);
  assert.ok(blankBoard.frames.every((f) => f.cameraMove !== 'Slide'));
});

test('Pass 3 Area 5: Carousels frameworks, Repurpose platform spacing button, and Notes Title backward compatibility', () => {
  const frameworkLabels = CAROUSEL_FRAMEWORKS.map((f) => f.label);
  assert.ok(!frameworkLabels.some((l) => /Filmmaking Lesson/i.test(l)));
  assert.ok(frameworkLabels.some((l) => /Personal Story/i.test(l)));

  const deck = createBlankCarouselDeck(5, undefined, {
    watermarkHandle: '@petalandstem',
  });
  assert.doesNotMatch(JSON.stringify(deck), /next shoot|darkroom/i);
  assert.match(deck.caption, /@petalandstem/);

  assert.equal(getPlatformSpacingButtonLabel('instagram'), 'Format IG Line Breaks');
  assert.equal(getPlatformSpacingButtonLabel('linkedin'), 'Format LinkedIn Spacing');
  assert.equal(getPlatformSpacingButtonLabel('x'), 'Format X Thread Breaks');
  assert.equal(getPlatformSpacingButtonLabel('tiktok'), 'Format Script Spacing');
  assert.equal(getPlatformSpacingButtonLabel('youtube'), 'Format Script Spacing');

  // Notes Title field & legacy body-only note backward compatibility
  assert.equal(canSaveQuickNote({ title: 'Spring Peony Hook', content: '' }), true);
  assert.equal(
    deriveNoteTitle('First line of legacy body note\nMore details below'),
    'First line of legacy body note'
  );
  assert.equal(
    deriveNoteTitle('Body text details', 'Explicit Custom Title'),
    'Explicit Custom Title'
  );
});
