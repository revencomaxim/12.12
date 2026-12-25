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

test('Sprint 2 UX simplification trims left dock, deduplicates mobile hub, makes board toolbars contextual, and compacts dense headers', () => {
  const dockSrc = fs.readFileSync(
    path.resolve('src/components/layout/FloatingNavDock.tsx'),
    'utf8'
  );
  const hubSrc = fs.readFileSync(
    path.resolve('src/components/layout/MobileCommandHub.tsx'),
    'utf8'
  );
  const boardSrc = fs.readFileSync(
    path.resolve('src/components/AiBoardCanvas.tsx'),
    'utf8'
  );
  const brainstormSrc = fs.readFileSync(
    path.resolve('src/components/BrainstormView.tsx'),
    'utf8'
  );
  const analyzerSrc = fs.readFileSync(
    path.resolve('src/components/VideoAnalyzerView.tsx'),
    'utf8'
  );

  // 1. Desktop left rail shows strictly the 6 CORE_DOCK_IDS + All Tools popover trigger (no 15-item PRO_DOCK_IDS vertical bloat)
  assert.doesNotMatch(dockSrc, /PRO_DOCK_IDS/);
  assert.match(dockSrc, /const visibleDockIds = CORE_DOCK_IDS;/);
  assert.match(dockSrc, /data-testid="floating-dock-more-btn"/);

  // 2. Mobile Command Hub removes the duplicate 9-tile mobile-pro-quick-studios grid while keeping Video Editor featured card
  assert.doesNotMatch(hubSrc, /mobile-pro-quick-studios/);
  assert.match(hubSrc, /hub-featured-video-editor-card/);

  // 3. AI Board Canvas gates per-node and per-group toolbars behind hover/focus/tap-selection (not always-mounted)
  assert.match(boardSrc, /const showNodeActions =/);
  assert.match(boardSrc, /const showGroupActions =/);
  assert.match(boardSrc, /data-node-actions-visible=\{showNodeActions \? 'true' : 'false'\}/);
  assert.match(boardSrc, /data-group-actions-visible=\{showGroupActions \? 'true' : 'false'\}/);
  assert.match(boardSrc, /\{!showNodeActions \? \(/);
  assert.match(boardSrc, /\{!isNodeCollapsed && showNodeActions && \(/);
  assert.match(boardSrc, /\{showGroupActions \? \(/);
  assert.match(boardSrc, /\{!isCollapsed && showGroupActions && \(/);
  assert.match(boardSrc, /e\.pointerType !== 'touch'/);

  // 4. Dense view headers collapse secondary controls cleanly with Flat Obsidian tokens and zero forbidden amber/orange/yellow/blur-3xl
  assert.match(brainstormSrc, /data-testid="brainstorm-compact-header"/);
  assert.match(brainstormSrc, /data-testid="brainstorm-workflow-toggle"/);
  assert.match(brainstormSrc, /data-testid="brainstorm-options-toggle"/);
  assert.match(analyzerSrc, /data-testid="analyzer-compact-topbar"/);

  const forbidden = /\b(?:amber|orange|yellow)-\d{2,3}\b|#E89D3C|\bblur-3xl\b/i;
  for (const [name, src] of [
    ['FloatingNavDock.tsx', dockSrc],
    ['MobileCommandHub.tsx', hubSrc],
    ['AiBoardCanvas.tsx', boardSrc],
    ['BrainstormView.tsx', brainstormSrc],
    ['VideoAnalyzerView.tsx', analyzerSrc],
  ]) {
    assert.doesNotMatch(src, forbidden, `Forbidden non-Flat-Obsidian token in ${name}`);
  }
});

test('Sprint 3 UX simplification declutters PhotoCarouselDesigner, deduplicates Profile/Settings, and turns VideoRadarFiltersSheet into an accordion', () => {
  const carouselSrc = fs.readFileSync(
    path.resolve('src/components/PhotoCarouselDesigner.tsx'),
    'utf8'
  );
  const profileSrc = fs.readFileSync(
    path.resolve('src/components/ProfileVoiceDnaView.tsx'),
    'utf8'
  );
  const settingsSrc = fs.readFileSync(
    path.resolve('src/components/StudioSettingsModal.tsx'),
    'utf8'
  );
  const filtersSrc = fs.readFileSync(
    path.resolve('src/components/VideoRadarFiltersSheet.tsx'),
    'utf8'
  );
  const appSrc = fs.readFileSync(path.resolve('src/App.tsx'), 'utf8');

  // 1. PhotoCarouselDesigner: single-row desktop & mobile toolbars, Canvas Options popovers, 5 grouped dock categories + segmented in-tray sub-tabs
  assert.match(carouselSrc, /data-testid="carousel-desktop-toolbar"/);
  assert.match(carouselSrc, /data-testid="carousel-mobile-toolbar"/);
  assert.match(carouselSrc, /data-testid="carousel-desktop-options-btn"/);
  assert.match(carouselSrc, /data-testid="carousel-desktop-options-popover"/);
  assert.match(carouselSrc, /data-testid="carousel-mobile-options-btn"/);
  assert.match(carouselSrc, /data-testid="carousel-mobile-options-popover"/);
  assert.match(carouselSrc, /data-testid="carousel-dock-subtabs-typography"/);
  assert.match(carouselSrc, /data-testid="carousel-dock-subtabs-canvas"/);

  // 2. ProfileVoiceDnaView vs StudioSettingsModal deduplication + cross-links
  assert.doesNotMatch(settingsSrc, /settings-tab-voice-dna/);
  assert.doesNotMatch(settingsSrc, /VoiceDnaSettingsTab/);
  assert.doesNotMatch(settingsSrc, /settings-camera-gear-section/);
  assert.match(settingsSrc, /data-testid="settings-open-profile-dna-card"/);
  assert.match(settingsSrc, /data-testid="settings-open-profile-dna-btn"/);
  // DM Bot panel rendered once in Integrations tab (not duplicated in General tab)
  const dmBotRenderMatches = settingsSrc.match(/<InstagramDmBotIntegrationsPanel\b/g) || [];
  assert.equal(dmBotRenderMatches.length, 1);

  assert.doesNotMatch(profileSrc, /dna-advanced-mode-toggle/);
  assert.match(profileSrc, /data-testid="dna-open-settings-banner"/);
  assert.match(profileSrc, /data-testid="dna-open-settings-preferences-btn"/);
  assert.match(appSrc, /onOpenProfileDna=\{\(\) => \{/);

  // 3. VideoRadarFiltersSheet: 4 progressive-disclosure accordion groups (primary expanded, 3 collapsed by default)
  assert.match(filtersSrc, /data-testid="videoradar-accordion-group-primary"/);
  assert.match(filtersSrc, /data-testid="videoradar-accordion-group-formatNiche"/);
  assert.match(filtersSrc, /data-testid="videoradar-accordion-group-metrics"/);
  assert.match(filtersSrc, /data-testid="videoradar-accordion-group-tools"/);
  assert.match(filtersSrc, /primary:\s*true,\s*formatNiche:\s*false,\s*metrics:\s*false,\s*tools:\s*false/);
  assert.match(filtersSrc, /videoradar-sheet-context-banner/);
  assert.match(filtersSrc, /videoradar-sheet-dna-niche-badge/);
  assert.match(filtersSrc, /videoradar-sheet-language-badge/);

  // 4. Flat Obsidian enforcement across all 4 Sprint 3 components
  const forbidden = /\b(?:amber|orange|yellow)-\d{2,3}\b|#E89D3C|\bblur-3xl\b/i;
  for (const [name, src] of [
    ['PhotoCarouselDesigner.tsx', carouselSrc],
    ['ProfileVoiceDnaView.tsx', profileSrc],
    ['StudioSettingsModal.tsx', settingsSrc],
    ['VideoRadarFiltersSheet.tsx', filtersSrc],
  ]) {
    assert.doesNotMatch(src, forbidden, `Forbidden non-Flat-Obsidian token in ${name}`);
  }
});


