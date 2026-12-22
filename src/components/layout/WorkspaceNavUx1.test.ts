import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import {
  buildCommandPaletteActions,
  filterCommandPaletteActions,
} from './CommandPalette.tsx';
import {
  DEFAULT_SUB_TABS,
  getStyleSubViews,
  resolveLegacyTabToDestination,
  resolveTopDestination,
  TOP_DESTINATIONS,
  type WorkspaceSubTabMap,
} from './workspaceNavigation.ts';

function stripComments(source: string): string {
  return source
    .replace(/\{\/\*[\s\S]*?\*\/\}/g, '')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/(^|[^:])\/\/.*$/gm, '$1');
}

function makeSubTabs(overrides: Partial<WorkspaceSubTabMap> = {}): WorkspaceSubTabMap {
  return { ...DEFAULT_SUB_TABS, ...overrides };
}

test('TOP_DESTINATIONS exposes strictly 4 plain-English destinations in exact order', () => {
  assert.equal(TOP_DESTINATIONS.length, 4);
  assert.deepEqual(
    TOP_DESTINATIONS.map((d) => d.label),
    ['Explore', 'Projects', 'Insights', 'Style']
  );
  assert.deepEqual(
    TOP_DESTINATIONS.map((d) => d.id),
    ['explore', 'projects', 'insights', 'style']
  );
});

test('resolveTopDestination & resolveLegacyTabToDestination map all legacy routes without dead ends', () => {
  assert.equal(
    resolveTopDestination({ activeSection: 'discover', activeSubTabs: makeSubTabs({ discover: 'videoradar' }) }),
    'explore'
  );
  assert.equal(
    resolveTopDestination({ activeSection: 'vault', activeSubTabs: makeSubTabs({ vault: 'saved-reels' }) }),
    'explore'
  );
  assert.equal(
    resolveTopDestination({ activeSection: 'studio', activeSubTabs: makeSubTabs({ studio: 'scripts' }) }),
    'projects'
  );
  assert.equal(
    resolveTopDestination({ activeSection: 'studio', activeSubTabs: makeSubTabs({ studio: 'visual-studio' }) }),
    'projects'
  );
  assert.equal(
    resolveTopDestination({ activeSection: 'video-editor', activeSubTabs: makeSubTabs() }),
    'projects'
  );
  assert.equal(
    resolveTopDestination({ activeSection: 'vault', activeSubTabs: makeSubTabs({ vault: 'blueprints' }) }),
    'projects'
  );
  assert.equal(
    resolveTopDestination({ activeSection: 'pipeline', activeSubTabs: makeSubTabs() }),
    'projects'
  );
  assert.equal(
    resolveTopDestination({
      activeSection: 'discover',
      activeSubTabs: makeSubTabs({ discover: 'tracked' }),
      discoverTrackedMode: 'my-channel',
    }),
    'insights'
  );
  assert.equal(
    resolveTopDestination({ activeSection: 'dna', activeSubTabs: makeSubTabs({ dna: 'profile' }) }),
    'style'
  );
  assert.equal(
    resolveTopDestination({ activeSection: 'dna', activeSubTabs: makeSubTabs({ dna: 'usage' }) }),
    'style'
  );
  assert.equal(
    resolveTopDestination({ activeSection: 'dna', activeSubTabs: makeSubTabs({ dna: 'account' }) }),
    'style'
  );
  assert.equal(
    resolveTopDestination({ activeSection: 'dna', activeSubTabs: makeSubTabs({ dna: 'system-status' }) }),
    'style'
  );

  const legacyCases: Array<[string, string, string, string]> = [
    ['videoradar', 'explore', 'discover', 'videoradar'],
    ['saved', 'explore', 'vault', 'saved-reels'],
    ['studio', 'projects', 'studio', 'scripts'],
    ['visual-studio', 'projects', 'studio', 'visual-studio'],
    ['video-editor', 'projects', 'video-editor', 'editor'],
    ['blueprints', 'projects', 'vault', 'blueprints'],
    ['pipeline', 'projects', 'pipeline', 'board'],
    ['pulse', 'insights', 'discover', 'tracked'],
    ['channel-pulse', 'insights', 'discover', 'tracked'],
    ['dna', 'style', 'dna', 'profile'],
    ['billing', 'style', 'dna', 'usage'],
    ['account', 'style', 'dna', 'account'],
    ['admin', 'style', 'dna', 'system-status'],
    ['dm-inbox', 'projects', 'dm-inbox', 'inbox'],
    ['video-analyzer', 'explore', 'video-analyzer', 'analyzer'],
  ];

  for (const [legacyKey, expectedDest, expectedSection, expectedSubTab] of legacyCases) {
    const resolved = resolveLegacyTabToDestination(legacyKey);
    assert.equal(resolved.destination, expectedDest, `destination mismatch for "${legacyKey}"`);
    assert.equal(resolved.section, expectedSection, `section mismatch for "${legacyKey}"`);
    assert.equal(resolved.subTab, expectedSubTab, `subTab mismatch for "${legacyKey}"`);
  }
});

test('getStyleSubViews gates Admin strictly behind isAdmin', () => {
  const regularUserTabs = getStyleSubViews(false);
  assert.deepEqual(
    regularUserTabs.map((t) => t.label),
    ['Your Style', 'Plan & Billing', 'Account']
  );
  assert.equal(regularUserTabs.some((t) => t.subTab === 'system-status'), false);

  const ownerTabs = getStyleSubViews(true);
  assert.deepEqual(
    ownerTabs.map((t) => t.label),
    ['Your Style', 'Plan & Billing', 'Account', 'Admin']
  );
});

test('workspace nav and header components contain zero consumer-facing "Brain V2" strings', () => {
  const filesToScan = [
    'src/components/layout/WorkspaceShell.tsx',
    'src/components/layout/FloatingNavDock.tsx',
    'src/components/layout/CommandPalette.tsx',
    'src/components/layout/workspaceNavigation.ts',
    'src/components/UpgradeOrTopUpSheet.tsx',
    'src/components/WorkspacePlanUsageView.tsx',
    'src/components/ScriptBriefCopilotPanel.tsx',
  ];

  for (const relPath of filesToScan) {
    const absPath = path.resolve(process.cwd(), relPath);
    const cleaned = stripComments(fs.readFileSync(absPath, 'utf8'));
    assert.equal(
      /\bBrain V2\b/i.test(cleaned),
      false,
      `Found consumer-facing "Brain V2" string in ${relPath}`
    );
  }
});

test('CommandPalette builds owner-gated actions and filters accurately including "Shot" and client scripts', () => {
  const sampleScripts = [
    {
      id: 'scr-alpha',
      title: 'Morning Coffee Hook Test',
      category: 'Talking Head',
      archived: false,
      updatedAt: '2026-12-22T10:00:00.000Z',
    },
    {
      id: 'scr-archived',
      title: 'Old Archived Draft',
      category: 'Story',
      archived: true,
      updatedAt: '2026-12-20T10:00:00.000Z',
    },
  ];

  const userActions = buildCommandPaletteActions({ isOwner: false, scripts: sampleScripts });
  assert.equal(userActions.some((a) => a.id === 'tool-admin-panel'), false);
  assert.equal(userActions.some((a) => a.id === 'project-scr-alpha'), true);
  assert.equal(userActions.some((a) => a.id === 'project-scr-archived'), false);

  const ownerActions = buildCommandPaletteActions({ isOwner: true, scripts: sampleScripts });
  assert.equal(ownerActions.some((a) => a.id === 'tool-admin-panel'), true);

  const shotResults = filterCommandPaletteActions(ownerActions, 'Shot');
  assert.ok(shotResults.length > 0);
  assert.equal(shotResults[0].id, 'tool-shot-list');
  assert.equal(shotResults[0].title, 'Shot List (9:16)');

  const billingResults = filterCommandPaletteActions(ownerActions, 'billing');
  assert.ok(billingResults.some((a) => a.id === 'tool-plan-billing'));

  const scriptResults = filterCommandPaletteActions(ownerActions, 'Morning Coffee');
  assert.equal(scriptResults[0].id, 'project-scr-alpha');
});
