import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  getOrganizedToolDirectory,
  getWorkspacePageGuide,
  WORKSPACE_TOOL_REGISTRY,
} from './workspaceNavigation';

test('getOrganizedToolDirectory exposes 100% of all 22 tools grouped clearly and filters by keyword', () => {
  const full = getOrganizedToolDirectory(true, '');
  const totalTools = full.reduce((sum, group) => sum + group.items.length, 0);
  assert.equal(totalTools, WORKSPACE_TOOL_REGISTRY.length);
  assert.equal(totalTools, 22);
  assert.deepEqual(
    full.map((g) => g.label),
    ['Discover & Research', 'Create & Edit', 'Library & Plan', 'Profile & Settings']
  );

  const captionSearch = getOrganizedToolDirectory(true, 'captions');
  assert.equal(captionSearch.length, 1);
  assert.equal(captionSearch[0].items[0].id, 'video-editor');

  const dmSearch = getOrganizedToolDirectory(true, 'instagram');
  assert.ok(dmSearch.some((g) => g.items.some((i) => i.id === 'dm-inbox')));
});

test('getWorkspacePageGuide returns clear plain-English title and subtitle for every primary surface', () => {
  const surfaces = [
    'videoradar',
    'vault',
    'studio',
    'video-editor',
    'pipeline',
    'calendar',
    'dna',
    'dm-inbox',
    'content-studio',
  ];
  for (const key of surfaces) {
    const guide = getWorkspacePageGuide(key);
    assert.ok(guide.title.length >= 4, `Expected title for ${key}`);
    assert.ok(guide.subtitle.length >= 16, `Expected clear subtitle for ${key}`);
  }
});

test('WorkspaceShell, FloatingNavDock, and App preserve clarity invariants and URL reload persistence', () => {
  const shellSrc = fs.readFileSync(
    path.resolve('src/components/layout/WorkspaceShell.tsx'),
    'utf8'
  );
  const dockSrc = fs.readFileSync(
    path.resolve('src/components/layout/FloatingNavDock.tsx'),
    'utf8'
  );
  const appSrc = fs.readFileSync(path.resolve('src/App.tsx'), 'utf8');

  const workspaceEn = JSON.parse(
    fs.readFileSync(path.resolve('src/i18n/locales/en/workspace.json'), 'utf8')
  ) as {
    nav?: { shell?: { askAi?: string; allTools?: string } };
    dock?: { directoryTitle?: string };
  };

  // Unified + New menu, docked compact Today's Plan, labeled Ask AI, no duplicate standalone IG Stories icon
  assert.match(shellSrc, /data-testid="desktop-quick-create-btn"/);
  assert.match(shellSrc, /<PersonalHelperPill \{\.\.\.mobileHelperProps\} compact \/>/);
  assert.match(shellSrc, /t\('nav\.shell\.askAi'\)/);
  assert.equal(workspaceEn.nav?.shell?.askAi, 'Ask AI');
  assert.doesNotMatch(shellSrc, /data-testid="global-quick-ig-stories-btn"/);
  assert.match(shellSrc, /t\('nav\.shell\.allTools'\)/);
  assert.equal(workspaceEn.nav?.shell?.allTools, 'All Tools');

  // Labeled left rail + searchable All Tools directory with pinned footer
  assert.match(dockSrc, /t\('workspace:dock\.directoryTitle'\)/);
  assert.equal(workspaceEn.dock?.directoryTitle, 'All YouTuMax Tools');
  assert.match(dockSrc, /data-testid="desktop-all-tools-search"/);
  assert.match(dockSrc, /flex-1 min-h-0 overflow-y-auto/);

  // Guest bootstrap preserves deep-link URL location across reloads
  assert.match(appSrc, /preserveLocation:\s*true/);
  assert.match(appSrc, /if\s*\(!preserveLocation\)/);
});
