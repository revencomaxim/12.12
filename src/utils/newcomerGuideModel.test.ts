import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  buildCoreToolTourSteps,
  computeResponsiveTourCardPosition,
  getContextualPageTooltipGuide,
  readToolHintsEnabled,
  readTourCompletionStatus,
  writeToolHintsEnabled,
  writeTourCompletionStatus,
} from './newcomerGuideModel';

test('buildCoreToolTourSteps covers all 6 core creator workflow stages in EN and RO', () => {
  for (const lang of ['en', 'ro'] as const) {
    const steps = buildCoreToolTourSteps(lang);
    assert.equal(steps.length, 6);
    assert.deepEqual(
      steps.map((s) => s.id),
      ['discover', 'vault', 'studio', 'video-editor', 'pipeline', 'ai-and-tools']
    );
    steps.forEach((step, idx) => {
      assert.equal(step.stepNumber, idx + 1);
      assert.ok(step.headline.trim().length > 8);
      assert.ok(step.description.trim().length > 16);
      assert.equal(step.highlights.length, 2);
      assert.ok(step.desktopSelector.includes('data-testid'));
      assert.ok(step.mobileSelector.includes('data-testid'));
    });
  }
});

test('getContextualPageTooltipGuide returns plain-English 3-tip guides for every core surface', () => {
  const surfaces = [
    'videoradar',
    'sounds',
    'vault',
    'notes',
    'scripts',
    'video-editor',
    'pipeline',
    'calendar',
    'dna',
  ];
  for (const key of surfaces) {
    const guide = getContextualPageTooltipGuide(key);
    assert.ok(guide.title.length > 0, `Missing title for ${key}`);
    assert.ok(guide.summary.length > 12, `Missing summary for ${key}`);
    assert.equal(guide.quickTips.length, 3, `Expected 3 quick tips for ${key}`);
    assert.ok(guide.proTip.length > 10, `Missing proTip for ${key}`);
  }
  const fallback = getContextualPageTooltipGuide('unknown-custom-view');
  assert.equal(fallback.surfaceKey, 'workspace');
  assert.equal(fallback.quickTips.length, 3);
});

test('computeResponsiveTourCardPosition clamps strictly inside every viewport from 360px to 1440px', () => {
  const cases = [
    {
      name: '360x740 mobile bottom nav target',
      vp: { width: 360, height: 740 },
      target: { top: 682, left: 6, width: 66, height: 50 },
      cardW: 336,
      cardH: 300,
      expectedPlacement: 'above',
    },
    {
      name: '375x667 mobile top bar target',
      vp: { width: 375, height: 667 },
      target: { top: 6, left: 260, width: 46, height: 44 },
      cardW: 351,
      cardH: 300,
      expectedPlacement: 'below',
    },
    {
      name: '768x1024 tablet left rail target',
      vp: { width: 768, height: 1024 },
      target: { top: 82, left: 18, width: 52, height: 40 },
      cardW: 380,
      cardH: 296,
      expectedPlacement: 'right',
    },
    {
      name: '1440x900 desktop top-right Ask AI target',
      vp: { width: 1440, height: 900 },
      target: { top: 12, left: 1290, width: 92, height: 40 },
      cardW: 380,
      cardH: 296,
      expectedPlacement: 'below',
    },
    {
      name: '1440x900 missing target fallback centers cleanly',
      vp: { width: 1440, height: 900 },
      target: null,
      cardW: 380,
      cardH: 296,
      expectedPlacement: 'center',
    },
  ] as const;

  for (const tc of cases) {
    const pos = computeResponsiveTourCardPosition(tc.target, tc.vp, tc.cardW, tc.cardH);
    const margin = tc.vp.width < 640 ? 12 : 20;
    assert.equal(pos.placement, tc.expectedPlacement, tc.name);
    assert.ok(pos.left >= margin, `${tc.name}: left ${pos.left} < ${margin}`);
    assert.ok(
      pos.left + pos.width <= tc.vp.width - margin,
      `${tc.name}: right ${pos.left + pos.width} exceeds ${tc.vp.width - margin}`
    );
    assert.ok(pos.top >= margin, `${tc.name}: top ${pos.top} < ${margin}`);
    assert.ok(
      pos.top + tc.cardH <= tc.vp.height - margin,
      `${tc.name}: bottom ${pos.top + tc.cardH} exceeds ${tc.vp.height - margin}`
    );
  }
});

test('tour completion and tool hints persistence round-trip safely', () => {
  const map = new Map<string, string>();
  const mockStorage: Pick<Storage, 'getItem' | 'setItem'> = {
    getItem: (k) => map.get(k) ?? null,
    setItem: (k, v) => {
      map.set(k, v);
    },
  };

  assert.equal(readTourCompletionStatus(mockStorage), 'pending');
  writeTourCompletionStatus('completed', mockStorage);
  assert.equal(readTourCompletionStatus(mockStorage), 'completed');
  writeTourCompletionStatus('dismissed', mockStorage);
  assert.equal(readTourCompletionStatus(mockStorage), 'dismissed');

  assert.equal(readToolHintsEnabled(mockStorage), true);
  writeToolHintsEnabled(false, mockStorage);
  assert.equal(readToolHintsEnabled(mockStorage), false);
  writeToolHintsEnabled(true, mockStorage);
  assert.equal(readToolHintsEnabled(mockStorage), true);
});

test('WorkspaceShell and WorkspaceTopStrip include responsive mobile/tablet and guide controls', () => {
  const shellSrc = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/layout/WorkspaceShell.tsx'),
    'utf8'
  );
  const stripSrc = fs.readFileSync(
    path.resolve(process.cwd(), 'src/components/layout/WorkspaceTopStrip.tsx'),
    'utf8'
  );

  assert.ok(shellSrc.includes('data-testid="desktop-guide-btn"'));
  assert.ok(shellSrc.includes('data-testid="mobile-guide-btn"'));
  assert.ok(shellSrc.includes('WorkspaceTooltipGuidePopover'));
  assert.ok(shellSrc.includes('ToolHintWrapper'));
  assert.ok(stripSrc.includes('hidden min-[400px]:block'));
});
