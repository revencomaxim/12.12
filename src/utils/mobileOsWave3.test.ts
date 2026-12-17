import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import {
  DISPLAY_FONTS_LINK_ID,
  DISPLAY_FONTS_URL,
  ensureDisplayFontsLoaded,
  resetDisplayFontsLoaderForTests,
} from './fontLoader';
import { createRadarFlushScheduler } from './radarFlushScheduler';
import {
  computeDueReminderSignature,
  countActiveScheduledReminders,
  createReminderClockScheduler,
} from './reminderClockUtils';
import { buildQuickJumpToolEntries } from '../components/QuickJumpModal';
import type { IdeaNote } from '../types/script';
import type { WorkspaceToolRegistryItem } from '../components/layout/workspaceNavigation';

const ROOT = process.cwd();
const readSource = (relPath: string) => fs.readFileSync(path.join(ROOT, relPath), 'utf8');

test('Part 1.1: SoundsLibraryView & SoundLabView restore Peak Drop, .WAV (NLE) + .M4A, and >= 44px touch targets on mobile', () => {
  const soundsSrc = readSource('src/components/SoundsLibraryView.tsx');
  const soundLabSrc = readSource('src/components/SoundLabView.tsx');

  // Peak Drop must NOT be hidden on mobile
  const peakDropIdx = soundsSrc.indexOf('sound-peak-drop-btn-');
  assert.ok(peakDropIdx > 0, 'sound-peak-drop-btn testid must exist');
  const peakDropBlock = soundsSrc.slice(peakDropIdx, peakDropIdx + 500);
  assert.equal(
    peakDropBlock.includes('hidden md:inline-flex'),
    false,
    'Peak Drop button must be visible on mobile (no hidden md:inline-flex)'
  );
  assert.ok(peakDropBlock.includes('min-h-[44px]'), 'Peak Drop button must be >= 44px tall on mobile');

  // Format-aware WAV + M4A controls must be rendered for both mobile & desktop
  assert.ok(soundsSrc.includes('sound-download-wav-btn-'), 'WAV download button must exist');
  assert.ok(soundsSrc.includes('sound-download-m4a-btn-'), 'M4A download button must exist');
  assert.ok(
    soundsSrc.includes('Download .WAV') && soundsSrc.includes('NLE'),
    'Must expose Download .WAV with NLE badge'
  );
  assert.ok(soundsSrc.includes('preferredAudioFormat'), 'Must respect Creator DNA preferredAudioFormat');
  assert.equal(
    soundsSrc.includes('hidden md:inline-flex items-stretch rounded-lg overflow-hidden'),
    false,
    'Format-aware download group must not be hidden on mobile'
  );

  // SoundLabView touch targets
  assert.ok(soundLabSrc.includes('min-h-[44px]'), 'SoundLabView actions must be >= 44px on mobile');
});

test('Part 1.2–1.4: Storyboard picker, Visual Studio single scroll + mobile actions sheet, Pipeline Overview toggle, Calendar 44px counters, StudioBottomDock mobile controls', () => {
  const appSrc = readSource('src/App.tsx');
  const vsInspectorSrc = readSource('src/components/visual-studio/VisualStudioInspector.tsx');
  const vsViewSrc = readSource('src/components/visual-studio/VisualStoryStudioView.tsx');
  const pipelineSrc = readSource('src/components/PipelineBoardSection.tsx');
  const calendarSrc = readSource('src/components/ProductionCalendarDashboard.tsx');
  const dnaSrc = readSource('src/components/ProfileVoiceDnaView.tsx');
  const dockSrc = readSource('src/components/StudioBottomDock.tsx');

  // Storyboard mobile Script Source Picker
  assert.ok(appSrc.includes('data-testid="mobile-storyboard-script-bar"'));
  assert.ok(appSrc.includes('testId="mobile-storyboard-script-sheet"'));
  assert.ok(appSrc.includes('mobile-storyboard-open-board-btn'));
  assert.ok(appSrc.includes('mobile-storyboard-create-script-btn'));

  // Visual Studio Inspector single-scroll + dvh + touch copy
  assert.equal(
    vsInspectorSrc.includes('max-h-[540px] overflow-y-auto'),
    false,
    'Nested mobile dual-scroll trap max-h-[540px] overflow-y-auto must be removed'
  );
  assert.ok(
    vsInspectorSrc.includes('lg:max-h-[calc(100dvh-220px)]'),
    'Desktop inspector max height must use 100dvh'
  );
  assert.ok(
    vsInspectorSrc.includes('Tap Frame to Upload or Paste'),
    'Touch/coarse-pointer upload hint must be present'
  );

  // Visual Story Studio aria-labels, mobile Actions sheet, on-demand font loader
  assert.ok(vsViewSrc.includes('ensureDisplayFontsLoaded()'));
  assert.ok(vsViewSrc.includes('testId="vs-mobile-actions-sheet"'));
  assert.ok(vsViewSrc.includes('aria-label="Hold Original"'));
  assert.ok(vsViewSrc.includes('aria-label="Save to Notes"'));
  assert.ok(vsViewSrc.includes('aria-label="Pin to Board"'));
  assert.ok(vsViewSrc.includes('aria-label="Export PNG"'));

  // Pipeline Carousel | Overview toggle visible on mobile
  assert.equal(
    pipelineSrc.includes("const effectiveViewMode: PipelineViewMode = isDesktopViewport ? viewMode : 'carousel';"),
    false,
    'Mobile must be allowed to switch between Carousel and Overview'
  );
  const toggleIdx = pipelineSrc.indexOf('data-testid="pipeline-view-mode-toggle"');
  assert.ok(toggleIdx > 0);
  const toggleBlock = pipelineSrc.slice(toggleIdx, toggleIdx + 1900);
  assert.equal(toggleBlock.includes('hidden md:inline-flex'), false);
  assert.ok(toggleBlock.includes('Overview'));

  // Calendar 44px counter buttons
  const decIdx = calendarSrc.indexOf('calendar-videos-decrement-btn');
  const incIdx = calendarSrc.indexOf('calendar-videos-increment-btn');
  assert.ok(decIdx > 0 && incIdx > 0);
  assert.ok(calendarSrc.slice(decIdx, decIdx + 550).includes('min-w-[44px] min-h-[44px]'));
  assert.ok(calendarSrc.slice(incIdx, incIdx + 550).includes('min-w-[44px] min-h-[44px]'));

  // Creator DNA >= 44px action buttons
  assert.ok(dnaSrc.includes('min-h-[44px] md:min-h-0 px-3.5 md:px-3'));

  // StudioBottomDock mobile subtitle + tall toggle
  assert.ok(dockSrc.includes('tall-toggle-btn'));
  assert.ok(dockSrc.includes('tray-subtitle'));
  assert.equal(
    dockSrc.includes('hidden sm:inline-flex items-center justify-center w-7 h-7'),
    false,
    'StudioBottomDock tall toggle must be visible on < 640px'
  );
});

test('Part 1.5: QuickJumpModal exposes all 21+ canonical tools including Visual Studio, Repurpose, Hook Bank, Sounds, SFX, Pipeline, Calendar and wires canonical navigation', () => {
  const navigatedTools: WorkspaceToolRegistryItem[] = [];
  const legacyCalls: Array<[string, string | undefined]> = [];

  const entries = buildQuickJumpToolEntries({
    onNavigateWorkspaceTool: (tool) => navigatedTools.push(tool),
    onNavigateTab: (tab, sub) => legacyCalls.push([tab, sub]),
    canViewSystemStatus: true,
  });

  const ids = new Set(entries.map((e) => e.id));
  const requiredIds = [
    'view-videoradar',
    'view-sounds',
    'view-sfx-vault',
    'view-sound-lab',
    'view-visual-studio',
    'view-content-studio',
    'view-hook-bank',
    'view-pipeline',
    'view-calendar',
    'view-aiboard',
    'view-studio',
    'view-carousels',
    'view-storyboard',
    'view-brainstorm',
    'view-vault',
    'view-notes',
    'view-dm-inbox',
    'view-video-analyzer',
    'view-dna',
    'view-system-status',
  ];

  for (const id of requiredIds) {
    assert.ok(ids.has(id), `QuickJump must include canonical tool entry: ${id}`);
  }
  assert.ok(entries.length >= 22, `Expected >= 22 tools, got ${entries.length}`);

  // Verify Visual Studio & Repurpose route through canonical onNavigateWorkspaceTool
  entries.find((e) => e.id === 'view-visual-studio')?.onSelect();
  entries.find((e) => e.id === 'view-content-studio')?.onSelect();
  assert.deepEqual(
    navigatedTools.map((t) => `${t.section}:${t.subTab}`),
    ['studio:visual-studio', 'content-studio:studio']
  );

  // Verify Hook Bank routes cleanly
  entries.find((e) => e.id === 'view-hook-bank')?.onSelect();
  assert.deepEqual(legacyCalls[0], ['library', 'hooks']);

  // Verify VisualViewport keyboard safety + >=16px search input + hidden ESC on touch
  const qjSrc = readSource('src/components/QuickJumpModal.tsx');
  assert.ok(qjSrc.includes('useVisualViewport()'), 'QuickJumpModal must use useVisualViewport()');
  assert.ok(qjSrc.includes('text-base sm:text-[14px]'), 'QuickJump search input must be >= 16px on mobile');
  assert.ok(qjSrc.includes('[@media(pointer:coarse)]:hidden'), 'Desktop ESC keycap must hide on coarse pointers');
});

test('Part 2.1: App.tsx conditionally mounts all 11 lazy modals and the global AiBoardCopilotDrawer sheet', () => {
  const appSrc = readSource('src/App.tsx');

  const gatedPatterns = [
    '{quickNoteOpen && (\n        <Suspense fallback={null}>\n          <QuickNoteCaptureModal',
    '{quickIgStoriesOpen && (\n        <Suspense fallback={null}>\n          <QuickIgStoriesModal',
    '{Boolean(filmingScript || filmingVisualBlueprint) && (\n        <Suspense fallback={null}>\n          <FilmingModeModal',
    '{settingsModalOpen && (\n        <Suspense fallback={null}>\n          <StudioSettingsModal',
    '{productTourOpen && (\n        <Suspense fallback={null}>\n          <InteractiveStudioTour',
    '{quickJumpOpen && (\n        <Suspense fallback={null}>\n          <QuickJumpModal',
    '{imageNoteModalOpen && (\n        <Suspense fallback={null}>\n          <ImageNoteCaptureModal',
    '{Boolean(scriptBriefModalState?.isOpen) && (\n        <Suspense fallback={null}>\n          <ScriptBriefInterviewModal',
    '{skillTrainerOpen && (\n        <Suspense fallback={null}>\n          <AiSkillTrainerModal',
    '{Boolean(pendingBoardImport) && (\n        <Suspense fallback={null}>\n          <BoardImportModal',
    '{Boolean(boardPendingAttachInsight) && (\n        <Suspense fallback={null}>\n          <ReelContextAttachModal',
    "{!isStudioAiAgent && mrCopilotOpen && (\n        <Suspense fallback={null}>\n          {renderUnifiedAiAgent('sheet')}",
  ];

  for (const pattern of gatedPatterns) {
    assert.ok(
      appSrc.includes(pattern),
      `Expected conditional lazy mount in App.tsx: ${pattern.split('\n')[0]}`
    );
  }
});

test('Part 2.2: index.html only loads 3 core fonts and ensureDisplayFontsLoaded() injects specialty display fonts idempotently once', () => {
  const html = readSource('index.html');
  assert.ok(html.includes('family=Barlow+Condensed'), 'Core font Barlow Condensed must stay in index.html');
  assert.ok(html.includes('family=Inter'), 'Core font Inter must stay in index.html');
  assert.ok(html.includes('family=JetBrains+Mono'), 'Core font JetBrains Mono must stay in index.html');

  for (const deferredFont of ['Caveat', 'Playfair+Display', 'Bebas+Neue', 'Oswald']) {
    assert.equal(
      html.includes(deferredFont),
      false,
      `Specialty font ${deferredFont} must NOT be eagerly loaded in index.html`
    );
  }

  // Test idempotent injection with mock Document
  resetDisplayFontsLoaderForTests();
  const appended: Array<{ id: string; rel: string; href: string }> = [];
  const mockDoc = {
    head: {
      appendChild(el: { id: string; rel: string; href: string }) {
        appended.push(el);
        return el;
      },
    },
    getElementById(id: string) {
      return appended.find((el) => el.id === id) || null;
    },
    createElement() {
      return { id: '', rel: '', href: '' };
    },
  };

  assert.equal(ensureDisplayFontsLoaded(mockDoc), true, 'First call should inject font link');
  assert.equal(ensureDisplayFontsLoaded(mockDoc), false, 'Second call must be idempotent no-op');
  assert.equal(appended.length, 1, 'Exactly one <link> should be appended');
  assert.equal(appended[0].id, DISPLAY_FONTS_LINK_ID);
  assert.equal(appended[0].rel, 'stylesheet');
  assert.equal(appended[0].href, DISPLAY_FONTS_URL);
  assert.ok(DISPLAY_FONTS_URL.includes('Bebas+Neue'));
  assert.ok(DISPLAY_FONTS_URL.includes('Caveat'));
  assert.ok(DISPLAY_FONTS_URL.includes('Oswald'));
  assert.ok(DISPLAY_FONTS_URL.includes('Playfair+Display'));
  resetDisplayFontsLoaderForTests();
});

test('Part 2.3a: VideoRadar 4s flush scheduler never ticks when inactive/hidden and flushes once on deactivation', () => {
  let intervalCb: (() => void) | null = null;
  let clearCount = 0;
  let startCount = 0;
  let flushCount = 0;
  let pauseCount = 0;

  const scheduler = createRadarFlushScheduler({
    intervalMs: 4000,
    isActiveTab: false,
    isVisible: true,
    onFlush: () => {
      flushCount += 1;
    },
    onPauseOrDeactivate: () => {
      pauseCount += 1;
    },
    setIntervalFn: (cb) => {
      startCount += 1;
      intervalCb = cb;
      return startCount as unknown as ReturnType<typeof setInterval>;
    },
    clearIntervalFn: () => {
      clearCount += 1;
      intervalCb = null;
    },
  });

  // Inactive on mount -> zero timers started
  assert.equal(startCount, 0);
  assert.equal(scheduler.isTimerRunning(), false);
  assert.equal(flushCount, 0);

  // Activate tab -> starts 4s interval
  scheduler.updateState({ isActiveTab: true });
  assert.equal(startCount, 1);
  assert.equal(scheduler.isTimerRunning(), true);
  assert.ok(intervalCb !== null);

  // Tick fires while active + visible
  const activeTick = intervalCb as (() => void) | null;
  assert.ok(activeTick !== null);
  activeTick();
  assert.equal(flushCount, 1);

  // Switch away from VideoRadar -> clears interval + flushes once immediately
  scheduler.updateState({ isActiveTab: false });
  assert.equal(clearCount, 1);
  assert.equal(scheduler.isTimerRunning(), false);
  assert.equal(flushCount, 2);
  assert.equal(pauseCount, 1);

  // Reactivate, then hide document -> clears interval + flushes once
  scheduler.updateState({ isActiveTab: true });
  assert.equal(startCount, 2);
  scheduler.updateState({ isVisible: false });
  assert.equal(clearCount, 2);
  assert.equal(scheduler.isTimerRunning(), false);
  assert.equal(flushCount, 3);
  assert.equal(pauseCount, 2);

  scheduler.destroy();
  assert.equal(flushCount, 4);
});

test('Part 2.3b: Reminder clock skips 30s interval when 0 reminders are scheduled and pauses when hidden', () => {
  const baseNow = Date.parse('2026-12-17T12:00:00Z');
  const notesNoReminders: IdeaNote[] = [
    {
      id: 'n1',
      title: 'Regular idea',
      content: 'No reminder',
      category: 'film-idea',
      status: 'inbox',
      pinned: false,
      remindAt: null,
      snoozeCount: 0,
      createdAt: '2026-12-16T10:00:00Z',
      updatedAt: '2026-12-16T10:00:00Z',
    },
    {
      id: 'n2',
      title: 'Done idea',
      content: 'Implemented',
      category: 'film-idea',
      status: 'implemented',
      pinned: false,
      remindAt: '2026-12-17T11:00:00Z',
      snoozeCount: 0,
      createdAt: '2026-12-16T10:00:00Z',
      updatedAt: '2026-12-16T10:00:00Z',
    },
  ];
  assert.equal(countActiveScheduledReminders(notesNoReminders), 0);

  const notesWithReminder: IdeaNote[] = [
    ...notesNoReminders,
    {
      id: 'n3',
      title: 'Shoot B-roll',
      content: 'Golden hour',
      category: 'film-idea',
      status: 'inbox',
      pinned: false,
      remindAt: '2026-12-17T11:55:00Z',
      snoozeCount: 0,
      createdAt: '2026-12-16T10:00:00Z',
      updatedAt: '2026-12-16T10:00:00Z',
    },
  ];
  assert.equal(countActiveScheduledReminders(notesWithReminder), 1);
  assert.equal(
    computeDueReminderSignature(notesWithReminder, baseNow),
    'n3:2026-12-17T11:55:00Z'
  );

  let starts = 0;
  let clears = 0;
  let ticks = 0;
  const clock = createReminderClockScheduler({
    activeRemindersCount: 0,
    isVisible: true,
    onTick: () => {
      ticks += 1;
    },
    setIntervalFn: () => {
      starts += 1;
      return starts as unknown as ReturnType<typeof setInterval>;
    },
    clearIntervalFn: () => {
      clears += 1;
    },
  });

  // 0 reminders -> NEVER starts interval
  assert.equal(starts, 0);
  assert.equal(clock.isTimerRunning(), false);

  // Add reminder -> starts interval
  clock.update({ activeRemindersCount: 1 });
  assert.equal(starts, 1);
  assert.equal(clock.isTimerRunning(), true);

  // Hide document -> pauses interval
  clock.update({ isVisible: false });
  assert.equal(clears, 1);
  assert.equal(clock.isTimerRunning(), false);

  // Return to visible -> triggers immediate catch-up check and restarts interval
  clock.update({ isVisible: true });
  assert.equal(ticks, 1);
  assert.equal(starts, 2);

  // Complete last reminder -> stops interval completely
  clock.update({ activeRemindersCount: 0 });
  assert.equal(clears, 2);
  assert.equal(clock.isTimerRunning(), false);
  clock.destroy();

  // Verify App.tsx delegates to ActiveReminderClock and no longer holds a root 30s interval
  const appSrc = readSource('src/App.tsx');
  assert.ok(appSrc.includes('<ActiveReminderClock'));
  assert.equal(appSrc.includes('window.setInterval(onInterval, 30_000)'), false);
});

test('Part 2.3c & 2.4: useSystemHealth pauses while hidden & mobile scrolling surfaces avoid unprefixed backdrop-blur-xl', () => {
  const healthSrc = readSource('src/hooks/useSystemHealth.ts');
  assert.ok(healthSrc.includes("document.visibilityState === 'visible'"));
  assert.ok(healthSrc.includes("addEventListener('visibilitychange'"));

  const dnaSrc = readSource('src/components/ProfileVoiceDnaView.tsx');
  assert.equal(
    dnaSrc.includes('bg-[#0D1117]/88 backdrop-blur-xl'),
    false,
    'ProfileVoiceDnaView must scope backdrop-blur-xl to md+ only'
  );
  assert.ok(dnaSrc.includes('hidden md:flex fixed inset-x-0 top-12'));

  const shellSrc = readSource('src/components/layout/WorkspaceShell.tsx');
  const mobileNavIdx = shellSrc.indexOf('data-testid="workspace-mobile-bottom-nav"');
  assert.ok(mobileNavIdx > 0);
  assert.equal(
    shellSrc.slice(mobileNavIdx, mobileNavIdx + 260).includes('backdrop-blur-xl'),
    false,
    'Mobile bottom nav should use solid high-contrast dark slate without mobile backdrop-blur-xl'
  );
});
