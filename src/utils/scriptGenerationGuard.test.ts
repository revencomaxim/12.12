import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_SCRIPT_TARGET_SECONDS,
  MIN_FULL_SCRIPT_OUTPUT_TOKENS,
  REQUIRED_TEXT_HOOK_STYLES,
  buildStrictScriptRetryPrompt,
  normalizeSixTextHooks,
  parseAndValidateGeneratedScriptText,
  parsePitchDurationSeconds,
  resolvePitchTargetDurationSeconds,
  validateGeneratedScriptCompleteness,
} from './scriptGenerationGuard.ts';
import {
  TIER_2_CREATIVE_MODEL,
  buildSanitizedModelConfig,
  resolveMaxOutputTokensForTask,
} from '../services/aiRouter.ts';

function buildValidCompleteScript(targetDurationSeconds = 50) {
  return {
    dayNumber: 31,
    seriesTotal: 30,
    title: 'Why Your Lens Choice Looks Amateur',
    subtitle: '(Fix Depth Without Buying New Glass)',
    category: 'Cinematography',
    targetDurationSeconds,
    targetLength: `~${targetDurationSeconds} seconds`,
    goal: 'Show creators why lighting distance beats expensive lenses.',
    studioSetup: {
      framingAndLighting: 'Chest-up 35mm medium close-up with 45-degree soft key light and subtle rim light.',
      bRollNeeded: 'Top/bottom split-screen comparing flat front-lit clip vs shaped key-light frame.',
    },
    timeline: [
      {
        timeSegment: '0:00 – 0:04',
        section: 'Visual Hook',
        visualCue: 'Split-screen: top flat front light, bottom crisp 45-degree cinematic key.',
        onScreenText: 'STOP BUYING NEW LENSES',
        spokenScript: 'Your footage looks cheap because your light is flat, not your lens.',
      },
      {
        timeSegment: '0:04 – 0:08',
        section: 'Retention Hook',
        visualCue: 'Fast punch-in on talking head holding a cheap kit lens.',
        onScreenText: 'SAME CAMERA. SAME LENS.',
        spokenScript: 'Both shots used the exact same camera and kit lens in one minute.',
      },
      {
        timeSegment: '0:08 – 0:18',
        section: 'Step 1',
        visualCue: 'Over-the-shoulder shot moving the softbox 45 degrees off axis.',
        onScreenText: 'MOVE KEY LIGHT 45°',
        spokenScript: 'First, get your key light off the camera axis so one side of your face falls into shadow.',
      },
      {
        timeSegment: '0:18 – 0:30',
        section: 'Step 2',
        visualCue: 'Tape measure showing 60 cm from face + quick exposure dial turn.',
        onScreenText: 'BRING LIGHT CLOSER',
        spokenScript: 'Second, pull the softbox closer to your face so the background drops darker automatically without touching aperture.',
      },
      {
        timeSegment: '0:30 – 0:42',
        section: 'Step 3 — Secret Sauce Twist',
        visualCue: 'Close-up clamping black duvetyn negative fill on shadow side.',
        onScreenText: 'ADD NEGATIVE FILL',
        spokenScript: 'Here is the secret sauce: hang a black bedsheet or foam board on the shadow side to double contrast instantly.',
      },
      {
        timeSegment: '0:42 – 0:50',
        section: 'Episodic CTA',
        visualCue: 'Side-by-side final graded frame + crisp talking-head outro.',
        onScreenText: 'SAVE THIS LIGHTING SETUP',
        spokenScript: 'Save this lighting diagram before your next shoot, and follow for tomorrow where I break down color contrast.',
      },
    ],
    textHooks: [
      { id: 'h1', style: 'controversial', label: 'Controversial', text: 'EXPENSIVE LENSES WON’T FIX FLAT LIGHT' },
      { id: 'h2', style: 'simple', label: 'Simple', text: '3-STEP CINEMATIC LIGHTING SETUP' },
      { id: 'h3', style: 'curious', label: 'Curious', text: 'WHY THIS $200 LENS LOOKS LIKE $3,000' },
      { id: 'h4', style: 'negative', label: 'Negative', text: 'STOP LIGHTING FROM BEHIND YOUR CAMERA' },
      { id: 'h5', style: 'positive', label: 'Positive', text: 'INSTANT FILM DEPTH IN 60 SECONDS' },
      { id: 'h6', style: 'story', label: 'Story / Real', text: 'HOW I FIXED MY FLATTEST STUDIO SHOTS' },
    ],
    caption: [
      'Your footage doesn’t need a $2,000 lens—it needs shadow contrast. 🎬',
      '',
      'Here’s the exact 3-step lighting tweak 👇',
      '',
      '💡 Move your key light 45° off camera axis to carve depth across your face',
      '📏 Pull the softbox closer so your background naturally falls off darker',
      '🖤 Add black negative fill on the shadow side for instant cinematic contrast',
      '🎥 Same camera, same kit lens—completely different production value',
      '',
      '📌 Save this setup for your next studio shoot & drop "LIGHT" if you want my gear diagram!',
      '',
      '#cinematography #videoproduction #lightingtips #filmmaking #contentcreator',
    ].join('\n'),
  };
}

test('parsePitchDurationSeconds parses pitch duration labels accurately and rejects < 20s values', () => {
  assert.equal(parsePitchDurationSeconds('~50 seconds'), 50);
  assert.equal(parsePitchDurationSeconds('50s'), 50);
  assert.equal(parsePitchDurationSeconds('45-55 seconds'), 50);
  assert.equal(parsePitchDurationSeconds('1m 30s'), 90);
  assert.equal(parsePitchDurationSeconds('1.5 min'), 90);
  assert.equal(parsePitchDurationSeconds('~15 seconds'), null);
  assert.equal(parsePitchDurationSeconds(15), null);
  assert.equal(parsePitchDurationSeconds(''), null);
});

test('resolvePitchTargetDurationSeconds prioritizes pitch duration, falls back to pill or 50s, never 15s', () => {
  assert.equal(
    resolvePitchTargetDurationSeconds({
      pitchTargetLength: '~50 seconds',
      selectedDurationSeconds: 40,
      styleTargetSeconds: 36,
    }),
    50
  );
  assert.equal(
    resolvePitchTargetDurationSeconds({
      pitchTargetLength: '',
      selectedDurationSeconds: 60,
      styleTargetSeconds: 36,
    }),
    60
  );
  assert.equal(
    resolvePitchTargetDurationSeconds({
      pitchTargetLength: '~15 seconds',
      selectedDurationSeconds: null,
      styleTargetSeconds: null,
    }),
    DEFAULT_SCRIPT_TARGET_SECONDS
  );
  assert.equal(DEFAULT_SCRIPT_TARGET_SECONDS, 50);
});

test('validateGeneratedScriptCompleteness rejects the truncated 1-beat / 1-hook / 57-char caption draft', () => {
  const truncatedDraft = {
    dayNumber: 1,
    seriesTotal: 30,
    title: 'Truncated Draft',
    subtitle: '(Cut Off)',
    category: 'Creator',
    targetLength: '~15 seconds',
    goal: 'Broken draft',
    studioSetup: {
      framingAndLighting: 'Chest-up',
      bRollNeeded: 'Split screen',
    },
    timeline: [
      {
        timeSegment: '0:00 – 0:05',
        section: 'Visual Hook',
        visualCue: 'Split-screen hook',
        onScreenText: 'HOOK',
        spokenScript: 'This got cut off after beat one.',
      },
    ],
    textHooks: [
      { id: 'h1', style: 'controversial', label: 'Controversial', text: 'ONLY ONE HOOK' },
    ],
    caption: 'Short 57-character caption that got clipped prematurely!!',
  };

  const result = validateGeneratedScriptCompleteness(truncatedDraft, {
    targetDurationSeconds: 50,
  });
  assert.equal(result.ok, false);
  if (!result.ok) {
    assert.equal(result.code, 'INCOMPLETE_BEATS');
    assert.ok(result.reasons.some((r) => r.includes('Only 1 beat')));
    assert.ok(result.reasons.some((r) => r.includes('Only 1 hook')));
    assert.ok(result.reasons.some((r) => r.includes('caption is too short')));
  }
});

test('parseAndValidateGeneratedScriptText rejects MAX_TOKENS and malformed JSON without silently accepting partial fragments', () => {
  const validJson = JSON.stringify(buildValidCompleteScript(50));

  const maxTokensResult = parseAndValidateGeneratedScriptText(validJson, {
    targetDurationSeconds: 50,
    finishReason: 'MAX_TOKENS',
  });
  assert.equal(maxTokensResult.ok, false);
  if (!maxTokensResult.ok) {
    assert.equal(maxTokensResult.code, 'MAX_TOKENS');
  }

  const malformedResult = parseAndValidateGeneratedScriptText('{"title":"Cut off mid-beat","timeline":[{"section":"Visual Hook"', {
    targetDurationSeconds: 50,
    finishReason: 'STOP',
  });
  assert.equal(malformedResult.ok, false);
  if (!malformedResult.ok) {
    assert.equal(malformedResult.code, 'INVALID_JSON');
  }
});

test('validateGeneratedScriptCompleteness rejects missing hook styles and short captions individually', () => {
  const missingStyleScript = buildValidCompleteScript(50);
  missingStyleScript.textHooks = missingStyleScript.textHooks.map((h) => ({
    ...h,
    style: 'simple',
    label: 'Simple',
  }));
  const hookRes = validateGeneratedScriptCompleteness(missingStyleScript, {
    targetDurationSeconds: 50,
  });
  assert.equal(hookRes.ok, false);
  if (!hookRes.ok) {
    assert.equal(hookRes.code, 'INCOMPLETE_HOOKS');
  }

  const shortCaptionScript = buildValidCompleteScript(50);
  shortCaptionScript.caption = 'Too short caption #reels';
  const capRes = validateGeneratedScriptCompleteness(shortCaptionScript, {
    targetDurationSeconds: 50,
  });
  assert.equal(capRes.ok, false);
  if (!capRes.ok) {
    assert.equal(capRes.code, 'INCOMPLETE_CAPTION');
  }
});

test('validateGeneratedScriptCompleteness accepts a complete 6-beat ~50s script with 6 distinct hook styles and full caption', () => {
  const validScript = buildValidCompleteScript(50);
  const res = parseAndValidateGeneratedScriptText(JSON.stringify(validScript), {
    targetDurationSeconds: 50,
    finishReason: 'STOP',
  });
  assert.equal(res.ok, true);
  if (res.ok) {
    assert.equal(res.beatCount, 6);
    assert.equal(res.hookCount, 6);
    assert.ok(res.captionLength >= 250);
  }

  const normalized = normalizeSixTextHooks(validScript.textHooks);
  assert.equal(normalized.length, 6);
  assert.deepEqual(
    normalized.map((h) => h.style),
    [...REQUIRED_TEXT_HOOK_STYLES]
  );
});

test('buildStrictScriptRetryPrompt embeds exact failure code and target duration requirements', () => {
  const retryPrompt = buildStrictScriptRetryPrompt(
    'BASE PROMPT',
    {
      code: 'MAX_TOKENS',
      reasons: ['Response hit MAX_TOKENS and was truncated mid-JSON.'],
    },
    50
  );
  assert.match(retryPrompt, /MAX_TOKENS/);
  assert.match(retryPrompt, /5 to 7 sequential beats/);
  assert.match(retryPrompt, /~50 seconds/);
  assert.match(retryPrompt, /EXACTLY 6 distinct On-Screen Text Hook Alternatives/);
});

test('aiRouter allocates >= 8192 maxOutputTokens for script-generate and allows 10240 on retry', () => {
  assert.ok(resolveMaxOutputTokensForTask('script-generate', 'lean') >= MIN_FULL_SCRIPT_OUTPUT_TOKENS);
  assert.ok(resolveMaxOutputTokensForTask('script-generate', 'vertex_power') >= 8192);

  const retryCfg = buildSanitizedModelConfig({
    model: TIER_2_CREATIVE_MODEL,
    thinkingLevel: 'medium',
    task: 'script-generate',
    rawConfig: { maxOutputTokens: 10240 },
  });
  assert.equal(retryCfg.maxOutputTokens, 10240);
});
