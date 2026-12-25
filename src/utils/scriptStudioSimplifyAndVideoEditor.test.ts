import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  SCRIPT_STUDIO_CANVAS_TABS,
  isScriptDraftEmpty,
} from './scriptStudioUtils';
import {
  DEFAULT_SUB_TABS,
  WORKSPACE_TOOL_REGISTRY,
  isSecondaryMobileHubDestination,
  parseWorkspaceLocationFromUrl,
  resolveAgentNavigateTarget,
  resolveCanonicalSurfaceKey,
  syncWorkspaceUrl,
} from '../components/layout/workspaceNavigation';
import {
  getLiveWorkspaceState,
  updateLiveWorkspaceState,
} from './ecosystemBus';
import {
  loadLocalRoughCutEdl,
  saveLocalRoughCutEdl,
  clearLocalRoughCutEdl,
  type RoughCutEdl,
} from '../services/videoEditor/roughCutEdlStorage';
import type { ScriptBlueprint } from '../types/script';

const REPO_ROOT = process.cwd();
const readSource = (relPath: string) => fs.readFileSync(path.join(REPO_ROOT, relPath), 'utf8');

function makeScript(overrides: Partial<ScriptBlueprint> = {}): ScriptBlueprint {
  return {
    id: 'script-test-1',
    title: 'Untitled Draft',
    subtitle: '',
    category: 'General',
    goal: '',
    dayNumber: 1,
    seriesTotal: 30,
    targetLength: '35-45s',
    format: 'talking_head',
    productionFormat: 'talking_head',
    audioDirection: '',
    studioSetup: {
      framingAndLighting: '',
      bRollNeeded: '',
    },
    caption: '',
    timeline: [
      {
        id: 'b1',
        timeSegment: '0:00 - 0:06',
        section: 'Hook',
        spokenScript: '',
        visualCue: '',
        deliveryNote: '',
        audioOrCutCue: '',
        onScreenText: '',
      },
    ],
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    ...overrides,
  };
}

function makeEdl(name: string, durationSec: number): RoughCutEdl {
  return {
    version: 1,
    fileFingerprint: { name, sizeBytes: 1024 * 512, durationSec },
    silenceSettings: {
      silenceThresholdDb: -36,
      minSilenceSec: 0.45,
      paddingMs: 80,
    },
    voicePreset: 'clean_voice',
    normalizeTo14Lufs: true,
    autoPunchIn: { enabled: false, scalePct: 112 },
    safeZoneOverlay: true,
    segments: [
      {
        id: 'seg-1',
        startSec: 0,
        endSec: Math.max(1, durationSec / 2),
        kind: 'speech',
        enabled: true,
      },
    ],
    captions: {
      enabled: true,
      stylePreset: 'dna_clean',
      placement: 'lower_third',
      cues: [],
    },
    updatedAt: new Date().toISOString(),
  };
}

test('Part 1: Script Studio strictly exposes 3 single-row tabs (Write | Shoot | Teleprompter) with zero Rough Cut tab inside Studio', () => {
  assert.deepEqual(
    SCRIPT_STUDIO_CANVAS_TABS.map((t) => ({ id: t.id, label: t.label })),
    [
      { id: 'spoken', label: 'Write' },
      { id: 'two_column', label: 'Shoot' },
      { id: 'teleprompter', label: 'Teleprompter' },
    ]
  );

  const canvasSrc = readSource('src/components/ScriptStudioDesktopCanvas.tsx');
  assert.equal(
    canvasSrc.includes('ScriptRoughCutEditor'),
    false,
    'ScriptStudioDesktopCanvas must not import or render ScriptRoughCutEditor'
  );
  assert.equal(
    canvasSrc.includes("canvasMode === 'rough_cut'"),
    false,
    'ScriptStudioDesktopCanvas must not have a rough_cut branch'
  );
  assert.match(
    canvasSrc,
    /data-testid="teleprompter-open-video-editor-btn"/,
    'Teleprompter footer must provide a 1-tap handoff to the standalone Video Editor'
  );
});

test('Part 1: Standalone Video Editor workspace is lazy-loaded in App.tsx and routed via nav, Hub, QuickCreate, QuickJump, and Brain V2', () => {
  const appSrc = readSource('src/App.tsx');
  assert.match(
    appSrc,
    /lazyWithRetry\(\(\)\s*=>\s*import\('\.\/components\/VideoEditorWorkspaceView'\)/,
    'App.tsx must strictly lazy-load VideoEditorWorkspaceView via lazyWithRetry'
  );
  assert.doesNotMatch(
    appSrc,
    /^import\s+.*VideoEditorWorkspaceView/m,
    'App.tsx must NOT statically import VideoEditorWorkspaceView'
  );

  const videoEditorTool = WORKSPACE_TOOL_REGISTRY.find((t) => t.id === 'video-editor');
  assert.ok(videoEditorTool, 'WORKSPACE_TOOL_REGISTRY must contain standalone video-editor');
  assert.equal(videoEditorTool.section, 'video-editor');
  assert.equal(videoEditorTool.subTab, 'editor');
  assert.equal(videoEditorTool.icon, 'scissors');

  assert.equal(
    resolveCanonicalSurfaceKey({
      activeSection: 'video-editor',
      activeSubTabs: { ...DEFAULT_SUB_TABS },
    }),
    'video-editor'
  );
  assert.equal(
    isSecondaryMobileHubDestination({
      activeSection: 'video-editor',
      activeSubTabs: { ...DEFAULT_SUB_TABS },
    }),
    true
  );

  assert.deepEqual(resolveAgentNavigateTarget('video-editor'), {
    section: 'video-editor',
    subTab: 'editor',
  });
  assert.deepEqual(resolveAgentNavigateTarget('rough-cut'), {
    section: 'video-editor',
    subTab: 'editor',
  });

  assert.equal(
    parseWorkspaceLocationFromUrl('https://youtumax.com/?section=video-editor').section,
    'video-editor'
  );
  assert.equal(
    parseWorkspaceLocationFromUrl('https://youtumax.com/?section=rough-cut').section,
    'video-editor'
  );

  const prevWindow = (globalThis as { window?: unknown }).window;
  let syncedUrl = '';
  (globalThis as { window?: unknown }).window = {
    location: { href: 'https://youtumax.com/?section=studio&tab=scripts' },
    history: {
      replaceState: (_s: unknown, _t: string, nextUrl: string) => {
        syncedUrl = nextUrl;
      },
    },
  };
  try {
    syncWorkspaceUrl('video-editor', 'editor');
    assert.equal(new URL(syncedUrl).searchParams.get('section'), 'video-editor');
  } finally {
    (globalThis as { window?: unknown }).window = prevWindow;
  }

  const hubSrc = readSource('src/components/layout/MobileCommandHub.tsx');
  assert.match(hubSrc, /data-testid="hub-featured-video-editor-card"/);
  const quickCreateSrc = readSource('src/components/layout/MobileQuickCreateSheet.tsx');
  assert.match(quickCreateSrc, /id:\s*'video-editor'/);
  assert.match(quickCreateSrc, /workspace:mobileQuickCreate\.videoEditorLabel/);
  const workspaceEn = JSON.parse(readSource('src/i18n/locales/en/workspace.json')) as {
    mobileQuickCreate?: { videoEditorLabel?: string };
  };
  assert.equal(workspaceEn.mobileQuickCreate?.videoEditorLabel, 'Edit Video / Rough Cut');
  const editorViewSrc = readSource('src/components/VideoEditorWorkspaceView.tsx');
  assert.match(editorViewSrc, /studio:videoEditor\.freeformNoScript/);
  const studioEn = JSON.parse(readSource('src/i18n/locales/en/studio.json')) as {
    videoEditor?: { freeformNoScript?: string };
  };
  assert.equal(studioEn.videoEditor?.freeformNoScript, 'Freeform / No Script');
  assert.match(editorViewSrc, /data-testid="video-editor-link-script-trigger"/);
  assert.match(editorViewSrc, /data-testid="mobile-video-editor-link-script-btn"/);
});

test('Part 1: roughCutEdlStorage persists standalone freeform projects and linked-script projects independently', () => {
  const prevWindow = (globalThis as { window?: unknown }).window;
  const store = new Map<string, string>();
  (globalThis as { window?: unknown }).window = {
    localStorage: {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => {
        store.set(k, v);
      },
      removeItem: (k: string) => {
        store.delete(k);
      },
    },
  };

  try {
    saveLocalRoughCutEdl('standalone-rough-cut', makeEdl('clipA.mp4', 12.4));
    saveLocalRoughCutEdl('script-42', makeEdl('take1.mov', 28.0));

    const loadedFreeform = loadLocalRoughCutEdl('standalone-rough-cut');
    const loadedLinked = loadLocalRoughCutEdl('script-42');

    assert.equal(loadedFreeform?.fileFingerprint.name, 'clipA.mp4');
    assert.equal(loadedLinked?.fileFingerprint.name, 'take1.mov');

    clearLocalRoughCutEdl('standalone-rough-cut');
    assert.equal(loadLocalRoughCutEdl('standalone-rough-cut'), null);
    assert.equal(loadLocalRoughCutEdl('script-42')?.fileFingerprint.name, 'take1.mov');
  } finally {
    (globalThis as { window?: unknown }).window = prevWindow;
  }
});

test('Part 1: Brain V2 liveSurfaceContext sanitizes and bounds videoEditorState strictly within token budget', () => {
  const longTitle = 'A'.repeat(200);
  const manyBeats = Array.from({ length: 18 }, (_, i) => i + 1);

  updateLiveWorkspaceState({
    activePage: 'video-editor',
    activeSurface: 'video-editor',
    videoEditorState: {
      linkedScriptTitle: longTitle,
      clipCount: 3,
      cutCount: 14,
      savedSec: 8.64,
      missingBeats: manyBeats,
    },
  });

  const live = getLiveWorkspaceState();
  assert.equal(live.activeSurface, 'video-editor');
  assert.equal(live.activePage, 'video-editor');
  assert.ok(live.videoEditorState);
  assert.equal(live.videoEditorState.linkedScriptTitle?.length, 80);
  assert.equal(live.videoEditorState.clipCount, 3);
  assert.equal(live.videoEditorState.cutCount, 14);
  assert.equal(live.videoEditorState.savedSec, 8.6);
  assert.equal(live.videoEditorState.missingBeats?.length, 10);
  assert.ok(
    JSON.stringify(live.videoEditorState).length < 1100,
    'Serialized videoEditorState must stay compact for <= 350 token liveSurfaceContext budget'
  );

  updateLiveWorkspaceState({
    activePage: 'studio',
    activeSurface: 'studio',
    videoEditorState: null,
  });
});

test('Part 2: isScriptDraftEmpty accurately distinguishes empty blank drafts from populated or briefed scripts', () => {
  assert.equal(isScriptDraftEmpty(null), true);
  assert.equal(isScriptDraftEmpty(makeScript()), true);
  assert.equal(
    isScriptDraftEmpty(
      makeScript({
        timeline: [
          {
            id: 'b1',
            timeSegment: '0:00 - 0:06',
            section: 'Hook',
            spokenScript: 'Stop editing 4K reels the slow way.',
            visualCue: '',
            deliveryNote: '',
            audioOrCutCue: '',
            onScreenText: '',
          },
        ],
      })
    ),
    false
  );
  assert.equal(
    isScriptDraftEmpty(
      makeScript({
        creativeBrief: {
          mode: 'from_scratch',
          answers: { topic: 'Workflow' },
          targetDurationSec: 45,
          shootStyle: 'talking_head',
          generatedAt: new Date().toISOString(),
        },
      })
    ),
    false
  );
});

test('Part 2 & Part 3: Script Studio simplification and all 4 mobile UX bug fixes are structurally verified', () => {
  const canvasSrc = readSource('src/components/ScriptStudioDesktopCanvas.tsx');
  assert.match(canvasSrc, /min-w-\[148px\]/, 'Shoot mode timecode input must have generous width to prevent truncation');
  assert.match(canvasSrc, /beat-toggle-cues-btn-/, 'Write mode must disclose production cues via per-beat toggle');
  assert.match(canvasSrc, /shoot-visual-textarea-/, 'Shoot mode must render multi-line AutoResizeTextarea for Visual / Shot');
  assert.match(canvasSrc, /shoot-delivery-textarea-/, 'Shoot mode must render multi-line AutoResizeTextarea for Delivery');
  assert.match(canvasSrc, /shoot-sfx-textarea-/, 'Shoot mode must render multi-line AutoResizeTextarea for SFX / Cut');
  assert.match(canvasSrc, /shoot-onscreen-textarea-/, 'Shoot mode must render multi-line AutoResizeTextarea for On-Screen');

  const shellSrc = readSource('src/components/layout/WorkspaceShell.tsx');
  assert.match(shellSrc, /hideMobileBottomNav\?:\s*boolean/);
  assert.match(shellSrc, /!hideMobileBottomNav && \(/);

  const appSrc = readSource('src/App.tsx');
  assert.match(appSrc, /hideMobileBottomNav=\{/);
  assert.match(appSrc, /data-testid="mobile-storyboard-back-to-script-btn"/);

  const trackerSrc = readSource('src/components/ProductionCalendarDashboard.tsx');
  assert.match(trackerSrc, /defaultCollapsed = true/);
  assert.match(trackerSrc, /data-testid="production-tracker-pill-toggle"/);

  const studioSrc = readSource('src/components/ScriptStudioView.tsx');
  assert.match(studioSrc, /data-testid="studio-new-script-btn"/);
  assert.match(studioSrc, /data-testid="script-empty-starter-canvas"/);
  assert.match(studioSrc, /data-testid="studio-mode-tablist"[\s\S]*flex-nowrap/);
  assert.match(studioSrc, /data-testid="studio-open-video-editor-btn"/);
  assert.equal(
    studioSrc.includes('Blueprint Editor'),
    false,
    'Duplicate Blueprint Editor / Pipeline Board toggle must be removed from Script Studio top bar'
  );
});
