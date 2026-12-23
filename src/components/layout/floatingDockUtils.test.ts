import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_SUB_TABS,
  getDesktopStandaloneSectionLabel,
  getDesktopSubTabsForView,
  getMobileSubTabsForSection,
  parseWorkspaceLocationFromUrl,
  syncWorkspaceUrl,
} from './workspaceNavigation';
import {
  DEFAULT_FLOATING_DOCK_ORDER,
  DEFAULT_PRIMARY_DOCK_ORDER,
  DEFAULT_SECONDARY_DOCK_ORDER,
  FLOATING_DOCK_STORAGE_KEY,
  PRIMARY_DOCK_STORAGE_KEY,
  SECONDARY_DOCK_STORAGE_KEY,
  loadFloatingDockOrder,
  loadPrimaryDockOrder,
  loadSecondaryDockOrder,
  reorderDockIds,
  reorderPrimaryDockIds,
  reorderSecondaryDockIds,
  resolveActiveDockId,
  sanitizeDockOrder,
  sanitizePrimaryDockOrder,
  sanitizeSecondaryDockOrder,
  saveFloatingDockOrder,
  savePrimaryDockOrder,
  saveSecondaryDockOrder,
} from './floatingDockUtils';

test('primary and secondary defaults match 12+3 desktop dock architecture with standalone video-editor', () => {
  assert.deepEqual(sanitizePrimaryDockOrder(null), [
    'discover',
    'brainstorm',
    'vault',
    'dm-inbox',
    'video-analyzer',
    'studio',
    'video-editor',
    'carousels',
    'content-studio',
    'pipeline',
    'pulse',
    'dna',
  ]);
  assert.deepEqual(sanitizeSecondaryDockOrder(null), ['notes', 'calendar', 'storyboard']);
  assert.equal(DEFAULT_PRIMARY_DOCK_ORDER.length, 12);
  assert.equal(DEFAULT_SECONDARY_DOCK_ORDER.length, 3);
  assert.equal(DEFAULT_FLOATING_DOCK_ORDER.length, 15);
});

test('primary and secondary sanitizers keep pills strictly disjoint and strip invalid/duplicate entries', () => {
  assert.deepEqual(sanitizePrimaryDockOrder(['notes', 'dna', 'calendar', 'vault', 'dna', 'storyboard']), [
    'dna',
    'vault',
    'dm-inbox',
    'video-analyzer',
    'discover',
    'brainstorm',
    'studio',
    'video-editor',
    'carousels',
    'content-studio',
    'pipeline',
    'pulse',
  ]);

  assert.deepEqual(sanitizeSecondaryDockOrder(['discover', 'calendar', 'studio', 'notes']), [
    'calendar',
    'storyboard',
    'notes',
  ]);
});

test('localStorage migration slots dm-inbox, video-analyzer, and video-editor cleanly while preserving custom order', () => {
  const store = new Map<string, string>();
  const mockStorage = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => {
      store.set(k, v);
    },
  };

  // Pre-D5 saved 9-item primary order (lacks dm-inbox, video-analyzer & video-editor)
  store.set(
    PRIMARY_DOCK_STORAGE_KEY,
    JSON.stringify([
      'discover',
      'brainstorm',
      'vault',
      'studio',
      'carousels',
      'content-studio',
      'pipeline',
      'pulse',
      'dna',
    ])
  );
  assert.deepEqual(loadPrimaryDockOrder(mockStorage), [
    'discover',
    'brainstorm',
    'vault',
    'dm-inbox',
    'video-analyzer',
    'studio',
    'video-editor',
    'carousels',
    'content-studio',
    'pipeline',
    'pulse',
    'dna',
  ]);

  // Pre-D1 saved 7-item primary order (has content-studio, lacks brainstorm, carousels, dm-inbox, video-analyzer, video-editor)
  store.set(
    PRIMARY_DOCK_STORAGE_KEY,
    JSON.stringify(['discover', 'vault', 'studio', 'content-studio', 'pipeline', 'pulse', 'dna'])
  );
  assert.deepEqual(loadPrimaryDockOrder(mockStorage), [
    'discover',
    'brainstorm',
    'vault',
    'dm-inbox',
    'video-analyzer',
    'studio',
    'video-editor',
    'carousels',
    'content-studio',
    'pipeline',
    'pulse',
    'dna',
  ]);

  // Pre-content-studio saved 6-item primary order (custom order with pulse first)
  store.set(
    PRIMARY_DOCK_STORAGE_KEY,
    JSON.stringify(['pulse', 'discover', 'vault', 'studio', 'pipeline', 'dna'])
  );
  assert.deepEqual(loadPrimaryDockOrder(mockStorage), [
    'pulse',
    'discover',
    'brainstorm',
    'vault',
    'dm-inbox',
    'video-analyzer',
    'studio',
    'video-editor',
    'carousels',
    'content-studio',
    'pipeline',
    'dna',
  ]);

  // Pre-D1 saved 2-item secondary order
  store.set(SECONDARY_DOCK_STORAGE_KEY, JSON.stringify(['notes', 'calendar']));
  assert.deepEqual(loadSecondaryDockOrder(mockStorage), ['notes', 'calendar', 'storyboard']);

  // Legacy combined key migration
  store.clear();
  store.set(
    FLOATING_DOCK_STORAGE_KEY,
    JSON.stringify(['studio', 'calendar', 'discover', 'notes', 'dna', 'vault', 'pipeline', 'pulse'])
  );
  assert.deepEqual(loadPrimaryDockOrder(mockStorage), [
    'studio',
    'video-editor',
    'carousels',
    'content-studio',
    'discover',
    'brainstorm',
    'dna',
    'vault',
    'dm-inbox',
    'video-analyzer',
    'pipeline',
    'pulse',
  ]);
  assert.deepEqual(loadSecondaryDockOrder(mockStorage), ['calendar', 'storyboard', 'notes']);

  // Save/load roundtrip
  const customPrimary = reorderPrimaryDockIds(DEFAULT_PRIMARY_DOCK_ORDER, 'dna', 'discover', 'before');
  savePrimaryDockOrder(customPrimary, mockStorage);
  saveSecondaryDockOrder(['storyboard', 'notes', 'calendar'], mockStorage);
  assert.deepEqual(loadPrimaryDockOrder(mockStorage), customPrimary);
  assert.deepEqual(loadSecondaryDockOrder(mockStorage), ['storyboard', 'notes', 'calendar']);
});

test('reorderDockIds moves items cleanly without duplicates and handles corrupted storage', () => {
  const before = reorderDockIds(DEFAULT_FLOATING_DOCK_ORDER, 'notes', 'discover', 'before');
  assert.equal(before[0], 'notes');
  assert.equal(before[1], 'discover');
  assert.equal(before.length, DEFAULT_FLOATING_DOCK_ORDER.length);

  const secondary = reorderSecondaryDockIds(
    DEFAULT_SECONDARY_DOCK_ORDER,
    'storyboard',
    'notes',
    'before'
  );
  assert.deepEqual(secondary, ['storyboard', 'notes', 'calendar']);

  const store = new Map<string, string>();
  const mockStorage = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => {
      store.set(k, v);
    },
  };
  saveFloatingDockOrder(before, mockStorage);
  assert.deepEqual(loadFloatingDockOrder(mockStorage), before);

  store.set(FLOATING_DOCK_STORAGE_KEY, '{broken json');
  assert.deepEqual(loadFloatingDockOrder(mockStorage), [...DEFAULT_FLOATING_DOCK_ORDER]);
  assert.deepEqual(sanitizeDockOrder(null), [...DEFAULT_FLOATING_DOCK_ORDER]);
});

test('resolveActiveDockId enforces mutually exclusive active highlighting across all 12 dock icons', () => {
  assert.equal(
    resolveActiveDockId({
      activeSection: 'discover',
      activeSubTabs: { ...DEFAULT_SUB_TABS, discover: 'videoradar' },
    }),
    'discover'
  );
  assert.equal(
    resolveActiveDockId({
      activeSection: 'discover',
      activeSubTabs: { ...DEFAULT_SUB_TABS, discover: 'tracked' },
      discoverTrackedMode: 'my-channel',
    }),
    'pulse'
  );
  assert.equal(
    resolveActiveDockId({
      activeSection: 'vault',
      activeSubTabs: { ...DEFAULT_SUB_TABS, vault: 'saved-reels' },
    }),
    'vault'
  );
  assert.equal(
    resolveActiveDockId({
      activeSection: 'vault',
      activeSubTabs: { ...DEFAULT_SUB_TABS, vault: 'quick-notes' },
    }),
    'notes'
  );
  assert.equal(
    resolveActiveDockId({
      activeSection: 'dm-inbox',
      activeSubTabs: { ...DEFAULT_SUB_TABS },
    }),
    'dm-inbox'
  );
  assert.equal(
    resolveActiveDockId({
      activeSection: 'video-analyzer',
      activeSubTabs: { ...DEFAULT_SUB_TABS },
    }),
    'video-analyzer'
  );
  assert.equal(
    resolveActiveDockId({
      activeSection: 'video-editor',
      activeSubTabs: { ...DEFAULT_SUB_TABS },
    }),
    'video-editor'
  );
  assert.equal(
    resolveActiveDockId({
      activeSection: 'studio',
      activeSubTabs: { ...DEFAULT_SUB_TABS, studio: 'ai-agent' },
    }),
    'studio'
  );
  assert.equal(
    resolveActiveDockId({
      activeSection: 'studio',
      activeSubTabs: { ...DEFAULT_SUB_TABS, studio: 'scripts' },
      studioScriptsMode: 'scripts',
    }),
    'studio'
  );
  assert.equal(
    resolveActiveDockId({
      activeSection: 'studio',
      activeSubTabs: { ...DEFAULT_SUB_TABS, studio: 'scripts' },
      studioScriptsMode: 'brainstorm',
    }),
    'brainstorm'
  );
  assert.equal(
    resolveActiveDockId({
      activeSection: 'studio',
      activeSubTabs: { ...DEFAULT_SUB_TABS, studio: 'scripts' },
      studioScriptsMode: 'storyboard',
    }),
    'storyboard'
  );
  assert.equal(
    resolveActiveDockId({
      activeSection: 'studio',
      activeSubTabs: { ...DEFAULT_SUB_TABS, studio: 'carousels' },
    }),
    'carousels'
  );
  assert.equal(
    resolveActiveDockId({
      activeSection: 'content-studio',
      activeSubTabs: { ...DEFAULT_SUB_TABS },
    }),
    'content-studio'
  );
  assert.equal(
    resolveActiveDockId({
      activeSection: 'pipeline',
      activeSubTabs: { ...DEFAULT_SUB_TABS },
      pipelineMode: 'shoot-board',
    }),
    'pipeline'
  );
  assert.equal(
    resolveActiveDockId({
      activeSection: 'pipeline',
      activeSubTabs: { ...DEFAULT_SUB_TABS },
      pipelineMode: 'timeline',
    }),
    'calendar'
  );
  assert.equal(
    resolveActiveDockId({
      activeSection: 'dna',
      activeSubTabs: { ...DEFAULT_SUB_TABS, dna: 'profile' },
    }),
    'dna'
  );
});

test('desktop sub-tab filtering cleanly de-mixes pills while keeping mobile tabs intact and gating System Status to admins', () => {
  // Discover desktop shows ONLY VideoRadar | Sounds Library
  assert.deepEqual(
    getDesktopSubTabsForView({
      activeSection: 'discover',
      activeSubTabs: { ...DEFAULT_SUB_TABS, discover: 'videoradar' },
    }).map((t) => t.id),
    ['videoradar', 'tracked', 'saved', 'sounds']
  );

  // My Channel Pulse hides Discover sub-tabs completely
  assert.deepEqual(
    getDesktopSubTabsForView({
      activeSection: 'discover',
      activeSubTabs: { ...DEFAULT_SUB_TABS, discover: 'tracked' },
      discoverTrackedMode: 'my-channel',
    }),
    []
  );

  // Vault desktop shows Projects | Blueprints / Hooks | Saved Sounds
  assert.deepEqual(
    getDesktopSubTabsForView({
      activeSection: 'vault',
      activeSubTabs: { ...DEFAULT_SUB_TABS, vault: 'projects' },
    }).map((t) => t.id),
    ['projects', 'blueprints', 'saved-sounds']
  );

  // Mobile Vault preserves all 4 tabs starting with Projects
  assert.deepEqual(
    getMobileSubTabsForSection('vault', false).map((t) => t.id),
    ['projects', 'blueprints', 'saved-sounds', 'quick-notes']
  );

  // Standalone Notes hides Vault sub-tabs completely
  assert.deepEqual(
    getDesktopSubTabsForView({
      activeSection: 'vault',
      activeSubTabs: { ...DEFAULT_SUB_TABS, vault: 'quick-notes' },
    }),
    []
  );

  // Studio desktop shows Script Studio | Strategy Board | Visual Studio
  assert.deepEqual(
    getDesktopSubTabsForView({
      activeSection: 'studio',
      activeSubTabs: { ...DEFAULT_SUB_TABS, studio: 'scripts' },
    }).map((t) => t.id),
    ['scripts', 'ai-agent', 'visual-studio']
  );

  // Brainstorm, Carousels, Storyboard, Repurpose hide Studio sub-tabs completely
  assert.deepEqual(
    getDesktopSubTabsForView({
      activeSection: 'studio',
      activeSubTabs: { ...DEFAULT_SUB_TABS, studio: 'carousels' },
    }),
    []
  );
  assert.deepEqual(
    getDesktopSubTabsForView({
      activeSection: 'studio',
      activeSubTabs: { ...DEFAULT_SUB_TABS, studio: 'scripts' },
      studioScriptsMode: 'brainstorm',
    }),
    []
  );
  assert.deepEqual(
    getDesktopSubTabsForView({
      activeSection: 'studio',
      activeSubTabs: { ...DEFAULT_SUB_TABS, studio: 'scripts' },
      studioScriptsMode: 'storyboard',
    }),
    []
  );
  assert.equal(
    getDesktopStandaloneSectionLabel({
      activeSection: 'content-studio',
      activeSubTabs: { ...DEFAULT_SUB_TABS },
    }).label,
    'Repurpose'
  );

  // Creator DNA System Status visible ONLY for admin users
  assert.deepEqual(
    getDesktopSubTabsForView({
      activeSection: 'dna',
      activeSubTabs: { ...DEFAULT_SUB_TABS, dna: 'profile' },
      isAdmin: false,
    }).map((t) => t.id),
    ['profile', 'usage']
  );
  assert.deepEqual(
    getDesktopSubTabsForView({
      activeSection: 'dna',
      activeSubTabs: { ...DEFAULT_SUB_TABS, dna: 'profile' },
      isAdmin: true,
    }).map((t) => t.id),
    ['profile', 'usage', 'system-status']
  );

  // Standalone DM Inbox & Video Analyzer have zero top sub-tabs and clean labels
  assert.deepEqual(
    getDesktopSubTabsForView({
      activeSection: 'dm-inbox',
      activeSubTabs: { ...DEFAULT_SUB_TABS },
    }),
    []
  );
  assert.deepEqual(
    getDesktopSubTabsForView({
      activeSection: 'video-analyzer',
      activeSubTabs: { ...DEFAULT_SUB_TABS },
    }),
    []
  );
  assert.equal(
    getDesktopStandaloneSectionLabel({
      activeSection: 'dm-inbox',
      activeSubTabs: { ...DEFAULT_SUB_TABS },
    }).label,
    'DM Inbox'
  );
  assert.equal(
    getDesktopStandaloneSectionLabel({
      activeSection: 'video-analyzer',
      activeSubTabs: { ...DEFAULT_SUB_TABS },
    }).label,
    'Video Analyzer'
  );

  // URL parsing for standalone desktop destinations
  assert.equal(
    parseWorkspaceLocationFromUrl('https://app.local/?section=brainstorm').studioScriptsMode,
    'brainstorm'
  );
  assert.equal(
    parseWorkspaceLocationFromUrl('https://app.local/?section=storyboard').studioScriptsMode,
    'storyboard'
  );
  assert.equal(
    parseWorkspaceLocationFromUrl('https://app.local/?section=carousels').subTabs.studio,
    'carousels'
  );
  assert.equal(
    parseWorkspaceLocationFromUrl('https://app.local/?section=notes').subTabs.vault,
    'quick-notes'
  );
  assert.equal(
    parseWorkspaceLocationFromUrl('https://app.local/?section=dm-inbox').section,
    'dm-inbox'
  );
  assert.equal(
    parseWorkspaceLocationFromUrl('https://app.local/?section=video-analyzer').section,
    'video-analyzer'
  );
  assert.equal(
    parseWorkspaceLocationFromUrl('https://app.local/?section=repurpose').section,
    'content-studio'
  );
  assert.equal(
    parseWorkspaceLocationFromUrl('https://app.local/?section=content-studio').section,
    'content-studio'
  );

  // syncWorkspaceUrl emits ?section=repurpose canonically for Repurpose
  const prevWindow = (globalThis as { window?: unknown }).window;
  let pushedUrl = '';
  (globalThis as { window?: unknown }).window = {
    location: { href: 'https://app.local/?section=discover&tab=videoradar' },
    history: {
      replaceState: (_state: unknown, _title: string, nextUrl: string) => {
        pushedUrl = nextUrl;
      },
    },
  };
  try {
    syncWorkspaceUrl('content-studio', 'studio' as never);
    assert.equal(new URL(pushedUrl).searchParams.get('section'), 'repurpose');
    assert.equal(new URL(pushedUrl).searchParams.get('tab'), null);
  } finally {
    (globalThis as { window?: unknown }).window = prevWindow;
  }
});

test('Core Loop (advancedMode=false) hides secondary studios while keeping Discover-to-Shoot intact', async () => {
  const nav = await import('./workspaceNavigation.ts');
  const coreTools = nav.getVisibleToolsForMode(false).map((t) => t.id);
  const allTools = nav.getVisibleToolsForMode(true).map((t) => t.id);

  assert.ok(coreTools.includes('videoradar'));
  assert.ok(coreTools.includes('sounds'));
  assert.ok(coreTools.includes('sfx-vault'));
  assert.ok(coreTools.includes('vault'));
  assert.ok(coreTools.includes('notes'));
  assert.ok(coreTools.includes('studio'));
  assert.ok(coreTools.includes('pipeline'));
  assert.ok(coreTools.includes('dna'));
  assert.ok(!coreTools.includes('carousels'));
  assert.ok(!coreTools.includes('aiboard'));
  assert.ok(!coreTools.includes('dm-inbox'));
  assert.ok(!coreTools.includes('storyboard'));
  assert.ok(allTools.length > coreTools.length);

  assert.equal(nav.isSurfaceAdvancedOnly('carousels'), true);
  assert.equal(nav.isSurfaceAdvancedOnly('aiboard'), true);
  assert.equal(nav.isSurfaceAdvancedOnly('videoradar'), false);
  assert.equal(nav.isSurfaceAdvancedOnly('studio'), false);

  assert.deepEqual(
    getDesktopSubTabsForView({
      activeSection: 'studio',
      activeSubTabs: { ...DEFAULT_SUB_TABS, studio: 'scripts' },
      advancedMode: false,
    }),
    []
  );
  assert.deepEqual(
    getDesktopSubTabsForView({
      activeSection: 'vault',
      activeSubTabs: { ...DEFAULT_SUB_TABS, vault: 'projects' },
      advancedMode: false,
    }).map((t) => t.id),
    ['projects', 'blueprints', 'saved-sounds']
  );
  assert.deepEqual(getMobileSubTabsForSection('studio', false, false), []);
  assert.deepEqual(
    getMobileSubTabsForSection('discover', false, false).map((t) => t.id),
    ['videoradar', 'tracked', 'saved']
  );
});

