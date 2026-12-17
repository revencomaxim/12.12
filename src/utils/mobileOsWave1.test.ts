import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  DEFAULT_SUB_TABS,
  WORKSPACE_TOOL_GROUP_ORDER,
  WORKSPACE_TOOL_REGISTRY,
  isSecondaryMobileHubDestination,
  resetWorkspaceScrollPosition,
  resolveAgentNavigateTarget,
  resolveAskPersonalHelperAction,
  resolveCanonicalSurfaceKey,
  serializeWorkspaceHistoryState,
} from '../components/layout/workspaceNavigation';
import type { AgentNavigateTargetView } from './ecosystemBus';
import {
  getWorkspaceScrollLockCount,
  lockWorkspaceBackgroundScroll,
} from './videoDetailsSheetUtils';

describe('Mobile OS Wave 1 — Single-Source Navigation Registry & Surface Keys', () => {
  it('registers all 19+ workspaces across discover, create, plan, and system groups with clean metadata', () => {
    assert.ok(WORKSPACE_TOOL_REGISTRY.length >= 19, 'Expected at least 19 registered tools');

    const seenIds = new Set<string>();
    const seenSurfaceKeys = new Set<string>();
    const countsByGroup = new Map<string, number>();

    for (const item of WORKSPACE_TOOL_REGISTRY) {
      assert.ok(item.id.trim().length > 0, 'Tool id must be non-empty');
      assert.ok(!seenIds.has(item.id), `Duplicate tool id: ${item.id}`);
      seenIds.add(item.id);

      assert.ok(!seenSurfaceKeys.has(item.surfaceKey), `Duplicate surfaceKey: ${item.surfaceKey}`);
      seenSurfaceKeys.add(item.surfaceKey);

      assert.ok(item.label.trim().length > 0, `Empty label for ${item.id}`);
      const wordCount = item.description.trim().split(/\s+/).length;
      assert.ok(
        wordCount >= 3 && wordCount <= 6,
        `Description for ${item.id} should be concise (3-6 words), got ${wordCount}: "${item.description}"`
      );
      assert.ok(item.icon.trim().length > 0, `Empty icon for ${item.id}`);
      assert.ok(WORKSPACE_TOOL_GROUP_ORDER.includes(item.group), `Invalid group: ${item.group}`);
      countsByGroup.set(item.group, (countsByGroup.get(item.group) || 0) + 1);
    }

    for (const group of WORKSPACE_TOOL_GROUP_ORDER) {
      assert.ok((countsByGroup.get(group) || 0) > 0, `Group "${group}" must contain at least one tool`);
    }

    const requiredToolIds = [
      'videoradar',
      'sounds',
      'sfx-vault',
      'sound-lab',
      'video-analyzer',
      'pulse',
      'tracked',
      'studio',
      'visual-studio',
      'carousels',
      'storyboard',
      'content-studio',
      'brainstorm',
      'aiboard',
      'vault',
      'notes',
      'pipeline',
      'calendar',
      'dm-inbox',
      'dna',
      'settings',
    ];
    for (const id of requiredToolIds) {
      assert.ok(seenIds.has(id), `Missing required workspace tool in registry: ${id}`);
    }
  });

  it('never collapses distinct surfaces in resolveCanonicalSurfaceKey', () => {
    assert.equal(
      resolveCanonicalSurfaceKey({
        activeSection: 'content-studio',
        activeSubTabs: { ...DEFAULT_SUB_TABS },
      }),
      'content-studio'
    );
    assert.equal(
      resolveCanonicalSurfaceKey({
        activeSection: 'dm-inbox',
        activeSubTabs: { ...DEFAULT_SUB_TABS },
      }),
      'dm-inbox'
    );
    assert.equal(
      resolveCanonicalSurfaceKey({
        activeSection: 'video-analyzer',
        activeSubTabs: { ...DEFAULT_SUB_TABS },
      }),
      'video-analyzer'
    );
    assert.equal(
      resolveCanonicalSurfaceKey({
        activeSection: 'studio',
        activeSubTabs: { ...DEFAULT_SUB_TABS, studio: 'visual-studio' },
      }),
      'visual-studio'
    );
    assert.equal(
      resolveCanonicalSurfaceKey({
        activeSection: 'pipeline',
        activeSubTabs: { ...DEFAULT_SUB_TABS },
        pipelineMode: 'timeline',
      }),
      'calendar'
    );
    assert.equal(
      resolveCanonicalSurfaceKey({
        activeSection: 'pipeline',
        activeSubTabs: { ...DEFAULT_SUB_TABS },
        pipelineMode: 'shoot-board',
      }),
      'pipeline'
    );
  });

  it('highlights the 5th thumb dock slot (Hub) only for secondary Hub destinations', () => {
    assert.equal(
      isSecondaryMobileHubDestination({
        activeSection: 'discover',
        activeSubTabs: { ...DEFAULT_SUB_TABS, discover: 'videoradar' },
      }),
      false
    );
    assert.equal(
      isSecondaryMobileHubDestination({
        activeSection: 'vault',
        activeSubTabs: { ...DEFAULT_SUB_TABS, vault: 'saved-reels' },
      }),
      false
    );
    assert.equal(
      isSecondaryMobileHubDestination({
        activeSection: 'studio',
        activeSubTabs: { ...DEFAULT_SUB_TABS, studio: 'scripts' },
        studioScriptsMode: 'scripts',
      }),
      false
    );
    assert.equal(
      isSecondaryMobileHubDestination({
        activeSection: 'pipeline',
        activeSubTabs: { ...DEFAULT_SUB_TABS },
        pipelineMode: 'shoot-board',
      }),
      false
    );

    // Secondary Hub destinations MUST highlight Hub
    assert.equal(
      isSecondaryMobileHubDestination({
        activeSection: 'dna',
        activeSubTabs: { ...DEFAULT_SUB_TABS },
      }),
      true
    );
    assert.equal(
      isSecondaryMobileHubDestination({
        activeSection: 'dm-inbox',
        activeSubTabs: { ...DEFAULT_SUB_TABS },
      }),
      true
    );
    assert.equal(
      isSecondaryMobileHubDestination({
        activeSection: 'video-analyzer',
        activeSubTabs: { ...DEFAULT_SUB_TABS },
      }),
      true
    );
    assert.equal(
      isSecondaryMobileHubDestination({
        activeSection: 'content-studio',
        activeSubTabs: { ...DEFAULT_SUB_TABS },
      }),
      true
    );
    assert.equal(
      isSecondaryMobileHubDestination({
        activeSection: 'pipeline',
        activeSubTabs: { ...DEFAULT_SUB_TABS },
        pipelineMode: 'timeline',
      }),
      true
    );
  });

  it('serializes clean history state and resets scroll on workspace scroll container', () => {
    const serialized = serializeWorkspaceHistoryState({
      section: 'pipeline',
      subTab: 'board',
      pipelineMode: 'timeline',
    });
    assert.deepEqual(serialized, {
      ytmWorkspaceNav: {
        section: 'pipeline',
        subTab: 'board',
        pipelineMode: 'timeline',
      },
    });

    let scrolledToTop: number | null = null;
    const mockDoc = {
      querySelector: (selector: string) => {
        if (selector === '[data-workspace-scroll-container="true"]') {
          return {
            scrollTop: 840,
            scrollTo: (opts: { top?: number }) => {
              scrolledToTop = opts.top ?? null;
            },
          } as unknown as Element;
        }
        return null;
      },
    };
    resetWorkspaceScrollPosition(mockDoc, null);
    assert.equal(scrolledToTop, 0);
  });
});

describe('Mobile OS Wave 1 — Brain V2 ui_command & Personal Helper Mobile Parity', () => {
  it('fixes Bug A: navigate("calendar") lands on pipeline + timeline mode', () => {
    const res = resolveAgentNavigateTarget('calendar');
    assert.equal(res.section, 'pipeline');
    assert.equal(res.subTab, 'board');
    assert.equal(res.pipelineMode, 'timeline');
  });

  it('fixes Bug B: navigate("sounds") defaults to Music Library unless subTarget specifies sfx or lab', () => {
    const defaultSounds = resolveAgentNavigateTarget('sounds');
    assert.equal(defaultSounds.section, 'discover');
    assert.equal(defaultSounds.subTab, 'sounds');
    assert.equal(defaultSounds.discoverSoundsMode, 'library');

    const sfxViaSubTarget = resolveAgentNavigateTarget('sounds', 'sfx');
    assert.equal(sfxViaSubTarget.discoverSoundsMode, 'sfx-vault');

    const labViaSubTarget = resolveAgentNavigateTarget('sounds', 'lab');
    assert.equal(labViaSubTarget.discoverSoundsMode, 'sound-lab');

    assert.equal(resolveAgentNavigateTarget('sfx').discoverSoundsMode, 'sfx-vault');
    assert.equal(resolveAgentNavigateTarget('sound-lab').discoverSoundsMode, 'sound-lab');
  });

  it('resolves all 20 canonical AgentNavigateTargetView targets without fallback collisions', () => {
    const allTargets: AgentNavigateTargetView[] = [
      'aiboard',
      'studio',
      'visual-studio',
      'vault',
      'videoradar',
      'sounds',
      'sfx',
      'sound-lab',
      'pulse',
      'video-analyzer',
      'dm-inbox',
      'pipeline',
      'calendar',
      'notes',
      'carousels',
      'brainstorm',
      'storyboard',
      'content-studio',
      'dna',
      'home',
    ];

    for (const target of allTargets) {
      const resolved = resolveAgentNavigateTarget(target);
      assert.ok(resolved.section, `Missing section for target "${target}"`);
      assert.ok(resolved.subTab, `Missing subTab for target "${target}"`);
    }

    assert.equal(resolveAgentNavigateTarget('visual-studio').subTab, 'visual-studio');
    assert.equal(resolveAgentNavigateTarget('video-analyzer').section, 'video-analyzer');
    assert.equal(resolveAgentNavigateTarget('dm-inbox').section, 'dm-inbox');
    assert.equal(resolveAgentNavigateTarget('content-studio').section, 'content-studio');
    assert.equal(resolveAgentNavigateTarget('pulse').discoverTrackedMode, 'my-channel');
    assert.equal(resolveAgentNavigateTarget('brainstorm').studioScriptsMode, 'brainstorm');
    assert.equal(resolveAgentNavigateTarget('storyboard').studioScriptsMode, 'storyboard');
  });

  it('fixes mobile Strategy Board Ask Personal Helper dead no-op', () => {
    assert.equal(
      resolveAskPersonalHelperAction({ isMobileViewport: true, isStudioAiAgent: true }),
      'board-mobile-chat'
    );
    assert.equal(
      resolveAskPersonalHelperAction({ isMobileViewport: false, isStudioAiAgent: true }),
      'board-desktop-agent'
    );
    assert.equal(
      resolveAskPersonalHelperAction({ isMobileViewport: true, isStudioAiAgent: false }),
      'global-copilot-sheet'
    );
    assert.equal(
      resolveAskPersonalHelperAction({ isMobileViewport: false, isStudioAiAgent: false }),
      'global-copilot-sheet'
    );
  });
});

describe('Mobile OS Wave 1 — Reference-Counted Background Scroll Lock', () => {
  it('preserves lock across nested Sheet A -> Modal B -> close Modal B -> close Sheet A and restores scrollTop', () => {
    const origDocument = globalThis.document;
    const origWindow = globalThis.window;

    const mockBody = {
      style: {
        position: '',
        top: '',
        left: '',
        right: '',
        width: '',
        overflow: '',
      },
    };
    const mockScroller = {
      scrollTop: 420,
      style: {
        overflowY: 'auto',
        overscrollBehavior: 'contain',
        scrollSnapType: 'y mandatory',
      },
    };
    let restoredWindowScrollY: number | null = null;

    (globalThis as unknown as Record<string, unknown>).document = {
      body: mockBody,
      querySelector: (selector: string) =>
        selector === '[data-workspace-scroll-container="true"]' ? mockScroller : null,
    };
    (globalThis as unknown as Record<string, unknown>).window = {
      scrollY: 120,
      scrollTo: (_x: number, y: number) => {
        restoredWindowScrollY = y;
      },
    };

    try {
      assert.equal(getWorkspaceScrollLockCount(), 0);

      // Open Sheet A
      const unlockA = lockWorkspaceBackgroundScroll();
      assert.equal(getWorkspaceScrollLockCount(), 1);
      assert.equal(mockBody.style.position, 'fixed');
      assert.equal(mockBody.style.top, '-120px');
      assert.equal(mockScroller.style.overflowY, 'hidden');
      assert.equal(mockScroller.style.scrollSnapType, 'none');

      // Open Modal B on top of Sheet A
      const unlockB = lockWorkspaceBackgroundScroll();
      assert.equal(getWorkspaceScrollLockCount(), 2);

      // Close Modal B — Sheet A is still open so background MUST stay locked
      unlockB();
      assert.equal(getWorkspaceScrollLockCount(), 1);
      assert.equal(mockBody.style.position, 'fixed');
      assert.equal(mockScroller.style.overflowY, 'hidden');

      // Releasing Modal B a second time must be idempotent
      unlockB();
      assert.equal(getWorkspaceScrollLockCount(), 1);

      // Simulate scrollTop drift while locked
      mockScroller.scrollTop = 0;

      // Close Sheet A — final unlock restores exact body/container styles and scrollTop
      unlockA();
      assert.equal(getWorkspaceScrollLockCount(), 0);
      assert.equal(mockBody.style.position, '');
      assert.equal(mockBody.style.overflow, '');
      assert.equal(restoredWindowScrollY, 120);
      assert.equal(mockScroller.style.overflowY, 'auto');
      assert.equal(mockScroller.style.overscrollBehavior, 'contain');
      assert.equal(mockScroller.style.scrollSnapType, 'y mandatory');
      assert.equal(mockScroller.scrollTop, 420);
    } finally {
      (globalThis as unknown as Record<string, unknown>).document = origDocument;
      (globalThis as unknown as Record<string, unknown>).window = origWindow;
    }
  });
});

describe('Mobile OS Wave 1 — iOS Safari Unlayered Anti-Zoom CSS & Theme-Color', () => {
  it('places @media (pointer: coarse) font-size: max(16px, 1em) outside all @layer blocks in src/index.css', () => {
    const cssPath = path.resolve(process.cwd(), 'src/index.css');
    const css = fs.readFileSync(cssPath, 'utf8');

    const mediaIndex = css.indexOf('@media (pointer: coarse)');
    assert.ok(mediaIndex !== -1, 'Expected @media (pointer: coarse) safeguard in src/index.css');

    // Compute brace depth up to mediaIndex (ignoring CSS comments)
    const before = css.slice(0, mediaIndex).replace(/\/\*[\s\S]*?\*\//g, '');
    let depth = 0;
    for (const ch of before) {
      if (ch === '{') depth += 1;
      else if (ch === '}') depth = Math.max(0, depth - 1);
    }
    assert.equal(
      depth,
      0,
      `Expected @media (pointer: coarse) to sit at top-level unlayered depth 0, found depth ${depth}`
    );

    const tail = css.slice(mediaIndex);
    assert.ok(
      tail.includes('font-size: max(16px, 1em)'),
      'Expected font-size: max(16px, 1em) inside @media (pointer: coarse)'
    );
    assert.ok(
      css.includes('background-color: #0B0E11'),
      'Expected html background-color: #0B0E11 in src/index.css'
    );
  });

  it('sets #0B0E11 theme-color in index.html', () => {
    const htmlPath = path.resolve(process.cwd(), 'index.html');
    const html = fs.readFileSync(htmlPath, 'utf8');
    assert.ok(
      html.includes('<meta name="theme-color" content="#0B0E11"'),
      'Expected <meta name="theme-color" content="#0B0E11" /> in index.html'
    );
  });
});
