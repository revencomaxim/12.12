import test from 'node:test';
import assert from 'node:assert/strict';

import type { CarouselDeck, CarouselSlide } from './carouselUtils.ts';
import {
  populateDeckSlideDesignsFromCopy,
  syncSlideCopyToPhotoLayers,
} from './carouselFeaturesUtils.ts';
import {
  BUILT_IN_CAROUSEL_STYLE_REFS,
  estimateScrimAlphaAtY,
  evaluateLayerReadability,
} from './carouselPhotoUtils.ts';
import { isCarouselInPipeline } from './workflowUtils.ts';
import {
  VAULT_HOOK_BANK,
  countSavedOrCustomHooks,
  reconcileSavedHookIds,
  type VaultHookItem,
} from '../data/vaultHookBank.ts';
import {
  buildPersonalHelperBrief,
  getLocalDateKey,
  stripMarkdownForPreview,
} from './personalHelperBrief.ts';
import { shouldAutoPausePlayingCard } from './videoRadarStateUtils.ts';

function makeSlide(overrides: Partial<CarouselSlide> = {}): CarouselSlide {
  return {
    id: 'slide-1',
    slideNumber: 1,
    role: 'hook',
    headline: 'Original Headline',
    bodyCopy: 'Original Body Copy',
    visualDirection: 'Wide studio frame',
    layoutCue: 'Centered bold typography',
    ...overrides,
  };
}

function makeDeck(overrides: Partial<CarouselDeck> = {}): CarouselDeck {
  const now = '2026-12-13T10:00:00.000Z';
  return {
    id: 'deck-p2-1',
    title: 'P2 Sync Deck',
    subtitle: 'Color grading mistakes',
    formatLabel: 'Tutorial',
    aspectRatio: '4:5',
    productionStage: 'idea',
    slides: [
      makeSlide({
        id: 's1',
        slideNumber: 1,
        headline: 'First Headline',
        bodyCopy: 'First Body',
      }),
      makeSlide({
        id: 's2',
        slideNumber: 2,
        role: 'value',
        headline: 'Second Headline',
        bodyCopy: 'Second Body',
      }),
    ],
    caption: '',
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
}

test('P2 §1.1: syncSlideCopyToPhotoLayers & populateDeckSlideDesignsFromCopy sync Copy Planner edits while preserving layout/fonts/photos', () => {
  const initialDeck = populateDeckSlideDesignsFromCopy(makeDeck());
  const firstDesign = initialDeck.slides[0].design!;
  const customSlide: CarouselSlide = {
    ...initialDeck.slides[0],
    headline: 'Updated Copy Planner Headline',
    bodyCopy: 'Updated Copy Planner Body',
    design: {
      ...firstDesign,
      photoId: 'custom-photo-1',
      textLayers: firstDesign.textLayers.map((layer) =>
        layer.role === 'headline'
          ? { ...layer, x: 48, y: 63, fontFamily: 'Serif', color: '#FDE047' }
          : layer
      ),
    },
  };

  const synced = syncSlideCopyToPhotoLayers(
    customSlide,
    0,
    2,
    BUILT_IN_CAROUSEL_STYLE_REFS[0],
    '4:5',
    true
  );

  assert.equal(synced.design?.photoId, 'custom-photo-1');
  const headlineLayer = synced.design?.textLayers.find((l) => l.role === 'headline');
  const bodyLayer = synced.design?.textLayers.find((l) => l.role === 'body');
  assert.equal(headlineLayer?.text, 'Updated Copy Planner Headline');
  assert.equal(headlineLayer?.x, 48);
  assert.equal(headlineLayer?.y, 63);
  assert.equal(headlineLayer?.fontFamily, 'Serif');
  assert.equal(headlineLayer?.color, '#FDE047');
  assert.equal(bodyLayer?.text, 'Updated Copy Planner Body');

  const deckEdited = {
    ...initialDeck,
    slides: [
      { ...customSlide, headline: 'Tab Switch Sync Title', bodyCopy: 'Tab Switch Body' },
      initialDeck.slides[1],
    ],
  };
  const tabSyncedDeck = populateDeckSlideDesignsFromCopy(deckEdited, {
    overwriteExistingText: true,
  });
  assert.equal(
    tabSyncedDeck.slides[0].design?.textLayers.find((l) => l.role === 'headline')?.text,
    'Tab Switch Sync Title'
  );
  assert.equal(
    tabSyncedDeck.slides[0].design?.textLayers.find((l) => l.role === 'headline')?.fontFamily,
    'Serif'
  );
});

test('P2 §1.3: isCarouselInPipeline identifies active pipeline decks accurately', () => {
  assert.equal(isCarouselInPipeline(undefined), false);
  assert.equal(isCarouselInPipeline({ productionStage: 'idea' }), false);
  assert.equal(isCarouselInPipeline({ productionStage: 'scripted' }), true);
  assert.equal(isCarouselInPipeline({ productionStage: 'shot' }), true);
  assert.equal(isCarouselInPipeline({ productionStage: 'edited' }), true);
  assert.equal(isCarouselInPipeline({ productionStage: 'posted' }), true);
});

test('P2 §1.4: evaluateLayerReadability flags low-contrast *accent* color over dark/bright regions & scrim strengthens lower-mid contrast', () => {
  // White main text on dark background passes crisp; dark-purple accent color should drop contrast honestly
  const whiteOnly = evaluateLayerReadability(0.08, '#FFFFFF', 0, '#070B0E', 'none', '#070B0E');
  const withDarkAccent = evaluateLayerReadability(
    0.08,
    '#FFFFFF',
    0,
    '#070B0E',
    'none',
    '#070B0E',
    '#1E1B4B'
  );
  assert.equal(whiteOnly.status, 'high');
  assert.ok(withDarkAccent.contrastRatio < whiteOnly.contrastRatio);
  assert.equal(withDarkAccent.status, 'low');

  // Slide 01 default preset strengthens scrim & drop shadow for outdoor photo legibility
  assert.ok(BUILT_IN_CAROUSEL_STYLE_REFS[0].defaultScrimOpacity >= 0.9);
  assert.ok(BUILT_IN_CAROUSEL_STYLE_REFS[0].defaultShadowStrength >= 0.75);
  const midScrimAlpha = estimateScrimAlphaAtY({ type: 'bottom', opacity: 0.9, color: '#070B0E' }, 60);
  assert.ok(midScrimAlpha > 0.7);
});

test('P2 §2.8: Hook Bank Saved / Custom count deduplicates custom hooks (0 -> 2 -> 0) and purges orphaned IDs', () => {
  const builtin = VAULT_HOOK_BANK[0];
  const custom1: VaultHookItem = {
    id: 'custom-hook-1',
    category: 'Speed-Teach & Compressed Value',
    template: 'Test custom hook 1',
    formats: ['talking_head'],
    psychologyTag: 'Custom',
    isCustom: true,
  };
  const custom2: VaultHookItem = {
    id: 'custom-hook-2',
    category: 'Speed-Teach & Compressed Value',
    template: 'Test custom hook 2',
    formats: ['talking_head'],
    psychologyTag: 'Custom',
    isCustom: true,
  };

  // Start clean: 0
  assert.equal(countSavedOrCustomHooks([], [], VAULT_HOOK_BANK), 0);

  // Even if both custom IDs are ALSO inside savedIds (like handleCreateCustomHook stores), total must be 2 (not 4!)
  const customHooks = [custom1, custom2];
  const savedWithDupes = ['custom-hook-1', 'custom-hook-2'];
  const allHooks = [...customHooks, ...VAULT_HOOK_BANK];
  assert.equal(countSavedOrCustomHooks(savedWithDupes, customHooks, allHooks), 2);

  // Deleting both custom hooks while savedWithDupes still held stale IDs purges orphans -> 0!
  const remainingSaved = reconcileSavedHookIds(savedWithDupes, VAULT_HOOK_BANK);
  assert.deepEqual(remainingSaved, []);
  assert.equal(countSavedOrCustomHooks(savedWithDupes, [], VAULT_HOOK_BANK), 0);

  // Bookmarked built-in hook + 1 custom hook = 2
  assert.equal(
    countSavedOrCustomHooks([builtin.id, 'custom-hook-1'], [custom1], [custom1, ...VAULT_HOOK_BANK]),
    2
  );
});

test('P2 §2.7: AI Helper brief decrements badgeCount immediately when calendar task completes and formats weekly cadence', () => {
  const now = new Date(2026, 11, 16, 10, 0, 0); // Wednesday Dec 16, 2026
  const todayKey = getLocalDateKey(0, now);

  const briefPending = buildPersonalHelperBrief({
    helperName: 'Studio Director',
    dueReminders: [],
    scripts: [],
    carousels: [],
    calendarItems: [
      {
        id: 't1',
        dateKey: todayKey,
        title: 'Publish Reel breakdown',
        category: 'post',
        priority: 'important',
        completed: false,
        createdAt: '2026-12-16T08:00:00Z',
        updatedAt: '2026-12-16T08:00:00Z',
      },
    ],
    hasBrandDna: true,
    weeklyPostingGoal: 4,
    now,
  });

  assert.equal(briefPending.badgeCount, 1);
  assert.equal(briefPending.weeklyGoalStatus?.label, '1 / 4 planned this week');

  const briefCompleted = buildPersonalHelperBrief({
    helperName: 'Studio Director',
    dueReminders: [],
    scripts: [],
    carousels: [],
    calendarItems: [
      {
        id: 't1',
        dateKey: todayKey,
        title: 'Publish Reel breakdown',
        category: 'post',
        priority: 'important',
        completed: true,
        createdAt: '2026-12-16T08:00:00Z',
        updatedAt: '2026-12-16T09:00:00Z',
      },
    ],
    hasBrandDna: true,
    weeklyPostingGoal: 4,
    now,
  });

  assert.equal(briefCompleted.badgeCount, 0);
  assert.equal(briefCompleted.weeklyGoalStatus?.label, '1 / 4 planned this week');
});

test('P2 §3.10: stripMarkdownForPreview strips Markdown cleanly from Quick Jump Note titles', () => {
  assert.equal(
    stripMarkdownForPreview('## **Color Grading** _Checklist_ for [Studio](https://example.com)'),
    'Color Grading Checklist for Studio'
  );
  assert.equal(stripMarkdownForPreview('- `LUT_01` outdoor exposure tip'), 'LUT_01 outdoor exposure tip');
});

test('P2 §3.11: VideoRadar scroll-away auto-pause respects 0.35 visibility threshold after 450ms grace window', () => {
  assert.equal(
    shouldAutoPausePlayingCard({
      elapsedSincePlayMs: 200,
      rectHeight: 400,
      isIntersecting: false,
      intersectionRatio: 0,
      threshold: 0.35,
    }),
    false
  );
  assert.equal(
    shouldAutoPausePlayingCard({
      elapsedSincePlayMs: 600,
      rectHeight: 400,
      isIntersecting: true,
      intersectionRatio: 0.3,
      threshold: 0.35,
    }),
    true
  );
  assert.equal(
    shouldAutoPausePlayingCard({
      elapsedSincePlayMs: 600,
      rectHeight: 400,
      isIntersecting: true,
      intersectionRatio: 0.4,
      threshold: 0.35,
    }),
    false
  );
});
