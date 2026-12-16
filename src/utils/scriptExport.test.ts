import test from 'node:test';
import assert from 'node:assert/strict';
import type { ScriptBlueprint } from '../types/script.ts';
import {
  buildSafeScriptFilename,
  generateScriptDocxBlob,
  generateScriptPdfBlob,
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
  timeline: [
    {
      id: 'b1',
      timeSegment: '0:00 – 0:04',
      section: 'Visual Hook',
      visualCue: 'Split-screen 60fps vs 24fps',
      onScreenText: 'STOP SHOOTING 60FPS',
      spokenScript: 'If your gym videos look like TV instead of cinema, your frame rate is the problem.',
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

test('buildSafeScriptFilename produces clean slugified filenames for txt, pdf, and docx', () => {
  assert.equal(
    buildSafeScriptFilename(SAMPLE_SCRIPT, 'txt'),
    'day-31-why-60fps-ruins-cinematic-footage.txt'
  );
  assert.equal(
    buildSafeScriptFilename(SAMPLE_SCRIPT, 'pdf'),
    'day-31-why-60fps-ruins-cinematic-footage.pdf'
  );
  assert.equal(
    buildSafeScriptFilename({ dayNumber: 5, title: '   !!!   ' }, 'docx'),
    'day-5-untitled-script.docx'
  );
});

test('scriptToPlainText formats all blueprint sections without markdown clutter', () => {
  const txt = scriptToPlainText(SAMPLE_SCRIPT);
  assert.match(txt, /DAY 31 OF 30: Why 60fps Ruins Cinematic Footage!/);
  assert.match(txt, /1\. STUDIO & VISUAL SETUP/);
  assert.match(txt, /2\. SECOND-BY-SECOND SCRIPT & VISUAL TIMELINE/);
  assert.match(txt, /\[0:00 – 0:04\] 1\. VISUAL HOOK/);
  assert.match(txt, /STOP SHOOTING 60FPS/);
  assert.match(txt, /3\. SOCIAL CAPTION/);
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
