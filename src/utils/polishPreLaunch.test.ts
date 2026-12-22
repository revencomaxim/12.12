import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { sanitizeVisualProjectForCloud } from '../components/visual-studio/visualStudioStorage.ts';
import type { VisualProjectState } from '../components/visual-studio/types.ts';
import { LANDING_FEATURES, countWords } from './landingMinimalModel.ts';
import { PUBLIC_ROLLOVER_LABEL } from './publicPricingCatalog.ts';

const ROOT_DIR = path.resolve(import.meta.dirname, '../..');

test('zero premature 1-month credit rollover strings remain in billing catalog or in-app pricing views', () => {
  assert.match(PUBLIC_ROLLOVER_LABEL, /refresh every 30 days/i);
  assert.match(PUBLIC_ROLLOVER_LABEL, /Top-up credits never expire/i);

  const files = [
    'src/utils/publicPricingCatalog.ts',
    'server/planCatalog.ts',
    'src/components/UpgradeOrTopUpSheet.tsx',
    'src/components/WorkspacePlanUsageView.tsx',
  ];

  for (const relPath of files) {
    const src = fs.readFileSync(path.join(ROOT_DIR, relPath), 'utf8');
    assert.doesNotMatch(
      src,
      /1-month credit rollover/i,
      `${relPath} must not contain premature "1-month credit rollover" copy`
    );
  }
});

test('sanitizeVisualProjectForCloud strips blob and oversized data URLs while preserving linkedScriptId and shot beats', () => {
  const hugeDataUrl = `data:image/png;base64,${'A'.repeat(60_000)}`;
  const smallDataUrl = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAAB';
  const raw: VisualProjectState = {
    version: 1,
    projectId: 'vp-script-abc',
    linkedScriptId: 'script-abc',
    title: '3 Lighting Mistakes',
    aspectRatio: '9:16',
    activeSlideIndex: 0,
    updatedAt: '2026-12-22T20:00:00.000Z',
    slides: [
      {
        id: 'slide-1',
        title: 'Shot 1 · Hook',
        tastePackId: 'night-cinema',
        layoutMode: 'single',
        backgroundColor: '#08090a',
        grade: {
          exposure: 0,
          contrast: 10,
          highlightsShadows: 0,
          warmth: 0,
          matteLift: 5,
          saturation: 0,
          vignette: 10,
          filmGrain: 8,
          halation: 0,
          readabilityScrim: 30,
        },
        photos: [
          {
            slotIndex: 0,
            src: 'blob:https://youtumax.com/ephemeral-123',
            imageNoteId: 'note-r2-1',
            offsetX: 0,
            offsetY: 0,
            zoom: 1,
          },
          {
            slotIndex: 1,
            src: hugeDataUrl,
            imageNoteId: null,
            offsetX: 0,
            offsetY: 0,
            zoom: 1,
          },
          {
            slotIndex: 2,
            src: 'https://cdn.youtumax.com/frames/shot-1.jpg',
            imageNoteId: null,
            offsetX: 0,
            offsetY: 0,
            zoom: 1,
          },
          {
            slotIndex: 3,
            src: smallDataUrl,
            imageNoteId: null,
            offsetX: 0,
            offsetY: 0,
            zoom: 1,
          },
        ],
        graphics: [],
        texts: [
          {
            id: 't1',
            role: 'headline',
            text: 'Tight close-up by window',
            visible: true,
            x: 0.5,
            y: 0.5,
            maxWidthRatio: 0.8,
            fontId: 'inter',
            fontSize: 48,
            fontWeight: 700,
            align: 'center',
            letterSpacing: 0,
            lineHeight: 1.2,
            color: '#ffffff',
            shadow: false,
            outline: false,
            pillBackground: false,
            pillColor: '#000000',
            opacity: 1,
          },
        ],
      },
    ],
  };

  const sanitized = sanitizeVisualProjectForCloud(raw);
  assert.equal(sanitized.linkedScriptId, 'script-abc');
  assert.equal(sanitized.aspectRatio, '9:16');
  assert.equal(sanitized.slides.length, 1);
  assert.equal(sanitized.slides[0].texts[0].text, 'Tight close-up by window');
  assert.equal(sanitized.slides[0].photos[0].src, null);
  assert.equal(sanitized.slides[0].photos[0].imageNoteId, 'note-r2-1');
  assert.equal(sanitized.slides[0].photos[1].src, null);
  assert.equal(sanitized.slides[0].photos[2].src, 'https://cdn.youtumax.com/frames/shot-1.jpg');
  assert.equal(sanitized.slides[0].photos[3].src, smallDataUrl);
});

test('Landing page 5-pill showcase matches simplified workspace naming map cleanly', () => {
  assert.deepEqual(
    LANDING_FEATURES.map((f) => f.pillLabel),
    ['1. Explore', '2. AI Coach', '3. Script', '4. Shot List', '5. Insights']
  );
  assert.deepEqual(
    LANDING_FEATURES.map((f) => f.title),
    ['Explore', 'AI Coach', 'Script', 'Shot List', 'Insights']
  );
  for (const f of LANDING_FEATURES) {
    assert.ok(countWords(f.caption) <= 5, `Caption too long: ${f.caption}`);
  }
});
