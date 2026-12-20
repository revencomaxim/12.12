import test from 'node:test';
import assert from 'node:assert/strict';
import type { ScriptBlueprint } from '../types/script.ts';
import {
  buildSafeScriptFilename,
  generateScriptDocxBlob,
  generateScriptPdfBlob,
  scriptToJson,
  scriptToMarkdownDocument,
  scriptToPlainText,
} from './scriptExport.ts';

const SAMPLE_SCRIPT: ScriptBlueprint = {
  id: 'test-day-31',
  dayNumber: 31,
  seriesTotal: 30,
  title: 'Why 60fps Ruins Cinematic Footage!',
  subtitle: 'Locking the 180-Degree Shutter Rule',
  category: 'Camera & Exposure',
  targetLength: '~40 seconds',
  goal: 'Show why filming everyday action in 60fps produces a sports-broadcast look.',
  studioSetup: {
    framingAndLighting: 'Chest-up framing, cool key light left, warm tungsten bulb back-left.',
    bRollNeeded: 'Split-screen 60fps gym lift vs 24fps at 1/50 shutter.',
  },
  textHooks: [
    {
      id: 'h1',
      style: 'controversial',
      label: 'Contrarian Take',
      text: 'Stop shooting gym B-roll in 60fps | unless you want it to look like daytime TV',
    },
  ],
  creativeBrief: {
    mode: 'from_scratch',
    answers: {},
    targetDurationSec: 45,
    difficultyLevel: 'advanced',
    generatedAt: '2026-11-25T00:00:00.000Z',
  },
  timeline: [
    {
      id: 'b1',
      timeSegment: '0:00 – 0:04',
      section: 'Visual Hook',
      visualCue: 'Split-screen 60fps | 24fps',
      onScreenText: 'STOP SHOOTING 60FPS',
      spokenScript: 'If your gym videos look like TV instead of cinema, your frame rate is the problem.',
      deliveryNote: 'Deadpan, slight lean-in',
      audioOrCutCue: 'Hard cut on "cinema" + sub-bass hit',
    },
    {
      id: 'b2',
      timeSegment: '0:04 – 0:10',
      section: 'Step 1',
      visualCue: 'Dial turning to 24fps',
      onScreenText: 'LOCK 24FPS + 1/50',
      spokenScript: 'Lock 24 frames per second and double it for your shutter speed.',
    },
  ],
  caption: 'Day 31/30: Why 60fps kills cinematic weight.\n\n1. Use 24fps.\n2. Lock 1/50 shutter.',
  source: 'generated',
  createdAt: '2026-11-25T00:00:00.000Z',
  updatedAt: '2026-11-25T00:00:00.000Z',
};

test('buildSafeScriptFilename produces clean slugified filenames for md, txt, pdf, docx, and json', () => {
  assert.equal(
    buildSafeScriptFilename(SAMPLE_SCRIPT, 'md'),
    'day-31-why-60fps-ruins-cinematic-footage.md'
  );
  assert.equal(
    buildSafeScriptFilename(SAMPLE_SCRIPT, 'txt'),
    'day-31-why-60fps-ruins-cinematic-footage.txt'
  );
  assert.equal(
    buildSafeScriptFilename(SAMPLE_SCRIPT, 'pdf'),
    'day-31-why-60fps-ruins-cinematic-footage.pdf'
  );
  assert.equal(
    buildSafeScriptFilename(SAMPLE_SCRIPT, 'json'),
    'day-31-why-60fps-ruins-cinematic-footage.json'
  );
  assert.equal(
    buildSafeScriptFilename({ dayNumber: 5, title: '   !!!   ' }, 'docx'),
    'day-5-untitled-script.docx'
  );
});

test('scriptToPlainText formats all blueprint sections, hooks, difficulty, and cues cleanly', () => {
  const txt = scriptToPlainText(SAMPLE_SCRIPT);
  assert.match(txt, /YOUTUMAX — PRODUCTION SCRIPT BLUEPRINT/);
  assert.match(txt, /DAY 31 OF 30: Why 60fps Ruins Cinematic Footage!/);
  assert.match(txt, /Difficulty Level: Advanced/);
  assert.match(txt, /OPENING HOOK OPTIONS/);
  assert.match(txt, /1\. \[Contrarian Take\]/);
  assert.match(txt, /1\. STUDIO & VISUAL SETUP/);
  assert.match(txt, /2\. SECOND-BY-SECOND SCRIPT & VISUAL TIMELINE/);
  assert.match(txt, /\[0:00 – 0:04\] 1\. VISUAL HOOK/);
  assert.match(txt, /STOP SHOOTING 60FPS/);
  assert.match(txt, /Delivery Note : Deadpan, slight lean-in/);
  assert.match(txt, /Audio \/ Cut\s+: Hard cut on "cinema" \+ sub-bass hit/);
  assert.match(txt, /3\. SOCIAL CAPTION/);
});

test('scriptToMarkdownDocument produces valid Markdown with escaped tables, hooks, and teleprompter block', () => {
  const md = scriptToMarkdownDocument(SAMPLE_SCRIPT);
  assert.match(md, /^# Day 31: Why 60fps Ruins Cinematic Footage! \(Locking the 180-Degree Shutter Rule\)/);
  assert.match(md, /- \*\*Difficulty Level:\*\* Advanced/);
  assert.match(md, /## Opening Hook Options/);
  assert.match(md, /## 1\. Studio & Visual Setup/);
  assert.match(md, /## 2\. Second-by-Second Script & Visual Timeline/);
  assert.match(md, /\| Time Segment \| Section \| Visual Cue \/ B-Roll \| On-Screen Text \| Spoken Script \|/);
  // Pipe characters inside beat cues must be escaped to / so Markdown tables stay intact
  assert.match(md, /Split-screen 60fps \/ 24fps/);
  assert.match(md, /## 3\. Clean Teleprompter Read-Through/);
  assert.match(md, /## Caption for Day 31/);
});

test('scriptToJson produces valid structured JSON containing timeline, hooks, and metadata', () => {
  const raw = scriptToJson(SAMPLE_SCRIPT);
  const parsed = JSON.parse(raw);
  assert.equal(parsed.schemaVersion, '1.0');
  assert.equal(parsed.dayNumber, 31);
  assert.equal(parsed.difficultyLevel, 'advanced');
  assert.equal(parsed.timeline.length, 2);
  assert.equal(parsed.timeline[0].deliveryNote, 'Deadpan, slight lean-in');
  assert.equal(parsed.textHooks.length, 1);
  assert.ok(parsed.spokenWordCount > 15);
});

test('generateScriptPdfBlob outputs a valid non-empty PDF binary', async () => {
  const blob = await generateScriptPdfBlob(SAMPLE_SCRIPT);
  assert.ok(blob.size > 1500, `Expected PDF blob > 1500 bytes, got ${blob.size}`);
  const header = new TextDecoder().decode(new Uint8Array(await blob.arrayBuffer()).slice(0, 5));
  assert.equal(header, '%PDF-');
});

test('generateScriptDocxBlob outputs a valid non-empty OOXML Word (.docx) archive', async () => {
  const blob = await generateScriptDocxBlob(SAMPLE_SCRIPT);
  assert.ok(blob.size > 2000, `Expected DOCX blob > 2000 bytes, got ${blob.size}`);
  const bytes = new Uint8Array(await blob.arrayBuffer());
  assert.equal(bytes[0], 0x50); // 'P'
  assert.equal(bytes[1], 0x4b); // 'K' (ZIP archive header)
});
