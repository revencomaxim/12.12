import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  VIDEO_EDITOR_TABS,
  countActivePolishEnhancements,
  formatExportDefaultSummary,
  getAiAlignActionLabel,
  shouldShowExportStudio,
  shouldShowMediaPoolSection,
} from './videoEditorUiModel';

const REPO_ROOT = process.cwd();
const readSource = (relPath: string) => fs.readFileSync(path.join(REPO_ROOT, relPath), 'utf8');

test('VIDEO_EDITOR_TABS defines strictly 3 short single-row tabs (Cut | Polish | Export)', () => {
  assert.deepEqual(
    VIDEO_EDITOR_TABS.map((t) => ({ id: t.id, label: t.label })),
    [
      { id: 'cut', label: 'Cut' },
      { id: 'polish', label: 'Polish' },
      { id: 'export', label: 'Export' },
    ]
  );
});

test('shouldShowExportStudio hides Export Studio until a video clip is loaded', () => {
  assert.equal(shouldShowExportStudio(false), false);
  assert.equal(shouldShowExportStudio(true), true);
});

test('shouldShowMediaPoolSection keeps single-clip view clean and reveals pool for multi-clip or B-roll', () => {
  assert.equal(shouldShowMediaPoolSection(0, 0), false);
  assert.equal(shouldShowMediaPoolSection(1, 0), false);
  assert.equal(shouldShowMediaPoolSection(2, 0), true);
  assert.equal(shouldShowMediaPoolSection(1, 1), true);
});

test('countActivePolishEnhancements counts active finishing tools accurately', () => {
  assert.equal(
    countActivePolishEnhancements({
      voicePreset: 'off',
      captionsEnabled: false,
      captionCueCount: 0,
      autoPunchInEnabled: false,
      safeZoneOverlay: false,
      musicEnabled: false,
    }),
    0
  );
  assert.equal(
    countActivePolishEnhancements({
      voicePreset: 'clean_voice',
      captionsEnabled: true,
      captionCueCount: 12,
      autoPunchInEnabled: true,
      safeZoneOverlay: false,
      musicEnabled: true,
    }),
    4
  );
});

test('formatExportDefaultSummary and getAiAlignActionLabel produce clean, concise labels', () => {
  assert.equal(
    formatExportDefaultSummary({
      resolution: '1080p',
      fps: 30,
      normalizeTo14Lufs: true,
      voicePreset: 'clean_voice',
      containerLabel: 'MP4',
    }),
    '1080p · 30 fps · -14 LUFS · MP4'
  );
  assert.equal(
    formatExportDefaultSummary({
      resolution: '720p',
      fps: 60,
      normalizeTo14Lufs: false,
      voicePreset: 'broadcast',
    }),
    '720p · 60 fps · Studio Broadcast'
  );

  assert.equal(
    getAiAlignActionLabel({ isAligning: false, stepLabel: null, hasLinkedScript: true }),
    'AI Script-Align'
  );
  assert.equal(
    getAiAlignActionLabel({ isAligning: false, stepLabel: null, hasLinkedScript: false }),
    'AI Auto-Cut & Captions'
  );
  assert.equal(
    getAiAlignActionLabel({ isAligning: true, stepLabel: 'Extracting audio...', hasLinkedScript: true }),
    'Extracting audio...'
  );
});

test('Simplified Video Editor preserves zero-wrap 3-tab bar, hidden empty export, and Pro export disclosure drawer', () => {
  const editorSrc = readSource('src/components/ScriptRoughCutEditor.tsx');
  assert.match(editorSrc, /shouldShowExportStudio\(/);
  assert.match(editorSrc, /shouldShowMediaPoolSection\(/);
  assert.match(editorSrc, /data-testid="video-editor-mode-tablist"/);
  assert.match(editorSrc, /data-testid=\{`video-editor-tab-\$\{tab\.id\}`\}/);
  assert.match(editorSrc, /data-testid="rough-cut-pro-export-toggle"/);
  assert.match(editorSrc, /data-testid="rough-cut-segments-toggle"/);
  assert.match(editorSrc, /data-testid="rough-cut-export-mp4-btn"/);
  assert.match(editorSrc, /data-testid="rough-cut-export-fcpxml-btn"/);
  assert.match(editorSrc, /data-testid="rough-cut-export-srt-btn"/);
  assert.match(editorSrc, /data-testid="rough-cut-export-wav-btn"/);
  assert.match(editorSrc, /data-testid="rough-cut-copy-sheet-btn"/);
});
