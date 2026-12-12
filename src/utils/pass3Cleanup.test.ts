import test from 'node:test';
import assert from 'node:assert/strict';
import {
  COPILOT_QUICK_MODES,
  buildActiveProjectCopilotContext,
  getCopilotQuickMode,
  resolveNextProductionAction,
} from './todayHqUtils';
import { CAROUSEL_DOCK_GROUPS } from './studioDockUtils';
import { hasVerifiedPerformanceMetrics } from './workflowUtils';
import type { IdeaNote, ScriptBlueprint } from '../types/script';
import type { CarouselDeck } from './carouselUtils';

function makeScript(overrides: Partial<ScriptBlueprint> = {}): ScriptBlueprint {
  return {
    id: overrides.id || 'script-1',
    dayNumber: 1,
    seriesTotal: overrides.seriesTotal ?? 1,
    category: overrides.category ?? 'Educational',
    title: overrides.title ?? '3 Lighting Mistakes That Flatten Solo Reels',
    subtitle: 'Lighting proof',
    targetLength: '35s',
    goal: 'Saves + Follows',
    productionStage: overrides.productionStage ?? 'scripted',
    studioSetup: {
      framingAndLighting: 'Window key light at 45 degrees',
      bRollNeeded: 'Before/after comparison clip',
    },
    timeline: overrides.timeline ?? [
      {
        id: 'b1',
        timeSegment: '0:00–0:03',
        section: 'Hook',
        visualCue: 'Split frame harsh overhead light vs soft side light',
        onScreenText: 'STOP FILMING UNDER CEILING LIGHTS',
        spokenScript: 'Your phone camera is fine—your overhead ceiling light is wrecking your shot.',
      },
      {
        id: 'b2',
        timeSegment: '0:03–0:15',
        section: 'Proof',
        visualCue: 'Turn off overhead light, step beside window',
        onScreenText: 'STEP 45° TO A WINDOW',
        spokenScript: 'Kill the overhead switch and stand 45 degrees to a single window.',
      },
    ],
    caption: 'Save this before your next solo shoot.',
    createdAt: '2026-12-01T10:00:00.000Z',
    updatedAt: '2026-12-07T10:00:00.000Z',
    ...overrides,
  };
}

function makeNote(overrides: Partial<IdeaNote> = {}): IdeaNote {
  return {
    id: overrides.id || 'note-1',
    title: overrides.title || 'Why hooks fail in second 2',
    content: overrides.content || 'Start with the finished result before explaining how.',
    category: 'hook',
    priority: overrides.priority || 'important',
    status: overrides.status || 'inbox',
    pinned: false,
    remindAt: null,
    snoozeCount: 0,
    createdAt: '2026-12-06T10:00:00.000Z',
    updatedAt: '2026-12-06T10:00:00.000Z',
    ...overrides,
  };
}

test('Unified YouTuMax Copilot exposes all 4 required quick modes', () => {
  const ids = COPILOT_QUICK_MODES.map((m) => m.id);
  assert.deepEqual(ids, ['director-audit', 'hook-rewrite', 'strategy', 'recording-recipe']);
  assert.equal(getCopilotQuickMode('director-audit')?.label, 'Director Audit');
  assert.equal(getCopilotQuickMode('general'), null);
});

test('buildActiveProjectCopilotContext injects full active script beats, caption, and checklist', () => {
  const script = makeScript();
  const ctx = buildActiveProjectCopilotContext({
    activeTab: 'studio',
    activeScript: script,
  });
  assert.ok(ctx);
  assert.equal(ctx.kind, 'script');
  assert.equal(ctx.hasPopulatedScript, true);
  assert.match(ctx.fullContextBlock, /3 Lighting Mistakes That Flatten Solo Reels/);
  assert.match(ctx.fullContextBlock, /0:00–0:03/);
  assert.match(ctx.fullContextBlock, /overhead ceiling light is wrecking your shot/);
  assert.match(ctx.fullContextBlock, /Save this before your next solo shoot/);
});

test('buildActiveProjectCopilotContext prioritizes active Carousel deck on Carousels tab', () => {
  const deck: CarouselDeck = {
    id: 'deck-1',
    title: '7 Hook Formulas That Actually Hold Attention',
    subtitle: 'Carousel deck',
    formatLabel: '7-Slide Value Deck',
    slides: [
      { id: 's1', slideNumber: 1, role: 'Cover', headline: 'Stop Writing Weak Hooks', bodyCopy: 'Use visual proof first', visualDirection: 'Bold portrait', layoutCue: 'Bold editorial center' },
    ],
    caption: 'Swipe to save.',
    createdAt: '2026-12-07T00:00:00.000Z',
    updatedAt: '2026-12-07T00:00:00.000Z',
  };
  const ctx = buildActiveProjectCopilotContext({
    activeTab: 'carousels',
    activeScript: makeScript(),
    activeCarousel: deck,
  });
  assert.ok(ctx);
  assert.equal(ctx.kind, 'carousel');
  assert.match(ctx.fullContextBlock, /7 Hook Formulas That Actually Hold Attention/);
  assert.match(ctx.fullContextBlock, /Stop Writing Weak Hooks/);
});

test('resolveNextProductionAction picks ONE deterministic Next Action across workspace states', () => {
  const empty = resolveNextProductionAction({ scripts: [], notes: [] });
  assert.equal(empty.kind, 'create-first-idea');
  assert.equal(empty.ctaLabel, 'Create Your First Idea');

  const withNote = resolveNextProductionAction({ scripts: [], notes: [makeNote()] });
  assert.equal(withNote.kind, 'develop-note');
  assert.equal(withNote.noteId, 'note-1');

  const withDraft = resolveNextProductionAction({
    scripts: [makeScript({ productionStage: 'idea' })],
    notes: [makeNote()],
  });
  assert.equal(withDraft.kind, 'continue-script');
  assert.equal(withDraft.ctaLabel, 'Continue Script');

  const withReady = resolveNextProductionAction({
    scripts: [
      makeScript({ id: 'draft-1', productionStage: 'idea' }),
      makeScript({ id: 'ready-1', productionStage: 'scripted', title: 'Ready To Shoot' }),
    ],
    notes: [makeNote()],
  });
  assert.equal(withReady.kind, 'film-ready-script');
  assert.equal(withReady.scriptId, 'ready-1');
  assert.equal(withReady.ctaLabel, 'Film Next Ready Script');
});

test('Carousel dock merges Photo and Effects into a single Visual & Effects panel', () => {
  const ids = CAROUSEL_DOCK_GROUPS.map((g) => g.id);
  assert.ok(ids.includes('visual'), 'Expected unified visual dock tab');
  assert.ok(!ids.includes('photo' as never), 'Redundant photo dock tab should be removed');
  assert.ok(!ids.includes('effects' as never), 'Redundant effects dock tab should be removed');
  const visualGroup = CAROUSEL_DOCK_GROUPS.find((g) => g.id === 'visual');
  assert.equal(visualGroup?.label, 'Visual & Effects');
});

test('hasVerifiedPerformanceMetrics unlocks on fetched Reel metrics while blocking empty drafts', () => {
  assert.equal(hasVerifiedPerformanceMetrics(null), false);
  assert.equal(hasVerifiedPerformanceMetrics({ views: 0, likes: 0, comments: 0, saves: 0 }), false);
  assert.equal(hasVerifiedPerformanceMetrics({ views: 4820 }), true);
  assert.equal(hasVerifiedPerformanceMetrics({ likes: 310 }), true);
  assert.equal(hasVerifiedPerformanceMetrics({ comments: 18 }), true);
});
