import test from 'node:test';
import assert from 'node:assert/strict';
import {
  detectDoneToScriptCommand,
  extractCleanScriptTitleHint,
  isMetaConfirmationMessage,
  parseStructuredScriptFromMarkdown,
  resolveScriptSourceFromMessages,
  stripChatMarkdown,
} from './chatToScriptUtils.ts';
import { convertBoardOutputToScriptBlueprint } from './aiBoardUtils.ts';

const SAMPLE_SCREENSHOT_DRAFT = `This 50-second pure-value script expands your three-step focus fix with natural breathing room, 12–14 word spoken lines, and 3–4 second visual proof cuts—ending clean with zero CTA.

### Shoot & Pacing Specs
* **Runtime & Framing:** ~0:50 at 24fps in vertical 9:16, lit with hard gym key light and moody shadows.
* **Retention Rhythm:** Cut to a new angle or 50mm/85mm macro B-roll every 3–4 seconds so the pacing never stalls.
* **Ending:** Cuts out on a crisp, locked-in lift—pure value, no prompt or CTA.

---

### 1. Hook — The Missed Focus Problem (0:00–0:11)
* **On-Screen Text:** \`missed focus mid-set\`
* **Visual Action:** Open on a soft, out-of-focus heavy rep; at 0:04, cut to you walking up to the tripod and squinting at the flip screen.
> "Nothing kills a good session faster than walking back and seeing missed focus."
> "I dealt with this for months before I fixed my solo camera workflow."
> "Here are the three steps I use so every set stays sharp."

### 2. Step 1 — Anticipate & Hit Focus Peak (0:11–0:21)
* **On-Screen Text:** \`01. set your focus zone\`
* **Visual Action:** Cut to you dropping chalk or a small plate to mark your stance; at 0:15, cut to an over-the-shoulder shot of the camera screen showing focus peaking.
> "Step one: anticipate your frame and set your focus zone before you lift."
> "Stay inside that exact spot so your lens stays locked on peak focus."

### 3. Step 2 — Lock Manual Focus (0:21–0:32)
* **On-Screen Text:** \`02. lock manual focus\`
* **Visual Action:** Macro 85mm close-up flipping the lens switch from AF to MF.
> "Step two: flip your lens into manual focus before you hit record."
> "Autofocus hunts in dim shadows, but locked manual focus never drifts."`;

const META_CONFIRM_BUBBLE = `**Ready Post Created & Wired!**

I spawned a **Ready Post** card right beside this chat with your finalized draft so you can **Review & Schedule it in Content Studio** anytime.`;

test('isMetaConfirmationMessage identifies Ready Post and system confirmation bubbles', () => {
  assert.equal(isMetaConfirmationMessage(META_CONFIRM_BUBBLE), true);
  assert.equal(isMetaConfirmationMessage('**Finalized & Sent to Script Studio!**\n\nAnalyzing your draft...'), true);
  assert.equal(isMetaConfirmationMessage('Sent to Script Studio! Analyzing your draft now.'), true);
  assert.equal(isMetaConfirmationMessage(SAMPLE_SCREENSHOT_DRAFT), false);
});

test('detectDoneToScriptCommand detects I am done, /done, and send-to-script variations', () => {
  assert.equal(detectDoneToScriptCommand("I'm done").isDone, true);
  assert.equal(detectDoneToScriptCommand("i'm done!").isDone, true);
  assert.equal(detectDoneToScriptCommand('/done').isDone, true);
  assert.deepEqual(detectDoneToScriptCommand('/done keep it 45s'), {
    isDone: true,
    customNote: 'keep it 45s',
  });
  assert.equal(detectDoneToScriptCommand('take this to script').isDone, true);
  assert.equal(detectDoneToScriptCommand('make the hook punchier').isDone, false);
});

test('resolveScriptSourceFromMessages skips confirmation bubble and pulls actual prior draft', () => {
  const messages = [
    { id: 'u1', role: 'user' as const, text: 'Write a 50s solo camera focus script with zero CTA' },
    { id: 'a1', role: 'assistant' as const, text: SAMPLE_SCREENSHOT_DRAFT },
    { id: 'u2', role: 'user' as const, text: "I'm done" },
    { id: 'a2', role: 'assistant' as const, text: META_CONFIRM_BUBBLE },
  ];

  // Clicking "To Script" on the confirmation bubble MUST pull a1, NOT a2!
  const resolvedFromMeta = resolveScriptSourceFromMessages({
    messages,
    clickedMessageId: 'a2',
    clickedMessageText: META_CONFIRM_BUBBLE,
  });

  assert.equal(resolvedFromMeta.usedPriorDraft, true);
  assert.ok(resolvedFromMeta.sourceText.includes('Nothing kills a good session faster'));
  assert.ok(!resolvedFromMeta.sourceText.includes('Ready Post Created'));
  assert.equal(resolvedFromMeta.titleHint, 'The Missed Focus Problem');
  assert.ok(resolvedFromMeta.conversationContext.includes('zero CTA'));
});

test('parseStructuredScriptFromMarkdown parses structured chat script cleanly with zero markdown or placeholders', () => {
  const script = parseStructuredScriptFromMarkdown({
    title: 'Shoot & Pacing Specs',
    content: SAMPLE_SCREENSHOT_DRAFT,
    brandName: 'YouTuMax',
  });

  assert.ok(script);
  assert.equal(script.title, 'The Missed Focus Problem');
  assert.equal(script.timeline.length, 3);
  assert.equal(script.timeline[0].timeSegment, '0:00–0:11');
  assert.equal(script.timeline[0].onScreenText, 'MISSED FOCUS MID-SET');
  assert.ok(script.timeline[0].visualCue.includes('soft, out-of-focus heavy rep'));
  assert.ok(script.timeline[0].spokenScript.includes('Nothing kills a good session faster'));
  assert.ok(!script.timeline[0].spokenScript.includes('**'));
  assert.ok(!script.timeline[0].spokenScript.includes('>'));
  assert.ok(script.studioSetup.framingAndLighting.includes('vertical 9:16'));
  assert.equal(script.targetLength, '~50 seconds');

  // Verify ZERO "[Expand ... beat from AI Board]" stubs
  for (const beat of script.timeline) {
    assert.ok(!/\[Expand /i.test(beat.spokenScript));
    assert.ok(!/\*\*/.test(beat.spokenScript));
  }
});

test('convertBoardOutputToScriptBlueprint strips markdown and never emits Expand beat placeholders', () => {
  const structured = convertBoardOutputToScriptBlueprint({
    title: 'Ready Post Created & Wired!',
    content: SAMPLE_SCREENSHOT_DRAFT,
    brandName: 'YouTuMax',
  });
  assert.equal(structured.title, 'The Missed Focus Problem');
  assert.equal(structured.timeline.length, 3);

  const plain = convertBoardOutputToScriptBlueprint({
    title: '**My Bold Idea**',
    content: '**Stop using auto ISO.**\n\nLock exposure before every shot.',
    brandName: 'YouTuMax',
  });
  assert.equal(plain.title, 'My Bold Idea');
  assert.equal(plain.timeline.length, 6);
  for (const beat of plain.timeline) {
    assert.ok(!/\[Expand /i.test(beat.spokenScript));
    assert.ok(!/\*\*/.test(beat.spokenScript));
  }
  assert.equal(stripChatMarkdown('**Hello** `world`'), 'Hello world');
  assert.equal(extractCleanScriptTitleHint(SAMPLE_SCREENSHOT_DRAFT), 'The Missed Focus Problem');
});
