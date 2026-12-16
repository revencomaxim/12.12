import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  collectSeenShortcodesForFreshReset,
  computeVideoRadarFallbackRowHeightPx,
  resolveDiscoverNavTapAction,
  shouldShowBackToTopPill,
} from './videoRadarScrollUtils.ts';

describe('resolveDiscoverNavTapAction', () => {
  it('opens VideoRadar fresh when tapped from another section or sub-tab', () => {
    assert.equal(
      resolveDiscoverNavTapAction({ isOnVideoRadar: false, scrollTop: 0 }),
      'navigate_fresh'
    );
    assert.equal(
      resolveDiscoverNavTapAction({ isOnVideoRadar: false, scrollTop: 950 }),
      'navigate_fresh'
    );
  });

  it('smooth-scrolls to top when already on VideoRadar and scrolled past 80px', () => {
    assert.equal(
      resolveDiscoverNavTapAction({ isOnVideoRadar: true, scrollTop: 81 }),
      'scroll_top'
    );
    assert.equal(
      resolveDiscoverNavTapAction({ isOnVideoRadar: true, scrollTop: 1420 }),
      'scroll_top'
    );
  });

  it('triggers fresh_reset when already on VideoRadar and near top (<= 80px)', () => {
    assert.equal(
      resolveDiscoverNavTapAction({ isOnVideoRadar: true, scrollTop: 0 }),
      'fresh_reset'
    );
    assert.equal(
      resolveDiscoverNavTapAction({ isOnVideoRadar: true, scrollTop: 80 }),
      'fresh_reset'
    );
  });
});

describe('shouldShowBackToTopPill', () => {
  it('shows only when scrolled past 400px with loaded cards and no active details modal', () => {
    assert.equal(
      shouldShowBackToTopPill({
        scrollTop: 399,
        isLoadingInitial: false,
        visibleCount: 8,
        isDetailsOpen: false,
      }),
      false
    );
    assert.equal(
      shouldShowBackToTopPill({
        scrollTop: 401,
        isLoadingInitial: false,
        visibleCount: 8,
        isDetailsOpen: false,
      }),
      true
    );
    assert.equal(
      shouldShowBackToTopPill({
        scrollTop: 900,
        isLoadingInitial: true,
        visibleCount: 8,
        isDetailsOpen: false,
      }),
      false
    );
    assert.equal(
      shouldShowBackToTopPill({
        scrollTop: 900,
        isLoadingInitial: false,
        visibleCount: 0,
        isDetailsOpen: false,
      }),
      false
    );
    assert.equal(
      shouldShowBackToTopPill({
        scrollTop: 900,
        isLoadingInitial: false,
        visibleCount: 8,
        isDetailsOpen: true,
      }),
      false
    );
    assert.equal(
      shouldShowBackToTopPill({
        scrollTop: 900,
        isLoadingInitial: false,
        visibleCount: 8,
        isDetailsOpen: false,
        isFiltersOpen: true,
      }),
      false
    );
  });
});

describe('collectSeenShortcodesForFreshReset', () => {
  it('deduplicates current reels and pending seen IDs cleanly', () => {
    const result = collectSeenShortcodesForFreshReset({
      currentReels: [
        { shortcode: 'ABC123' },
        { shortcode: ' DEF456 ' },
        { shortcode: '' },
        { shortcode: 'ABC123' },
      ],
      pendingSeenIds: ['DEF456', 'GHI789', ''],
    });
    assert.deepEqual(result, ['ABC123', 'DEF456', 'GHI789']);
  });
});

describe('computeVideoRadarFallbackRowHeightPx', () => {
  it('computes responsive row heights matching mobile and desktop card shells plus grid gap', () => {
    // Mobile 390x844: min(max(460, 844 - 160 = 684), 740) + 16 = 700
    assert.equal(
      computeVideoRadarFallbackRowHeightPx({ viewportWidth: 390, viewportHeight: 844 }),
      700
    );
    // Small mobile 375x667: min(max(460, 667 - 160 = 507), 740) + 16 = 523
    assert.equal(
      computeVideoRadarFallbackRowHeightPx({ viewportWidth: 375, viewportHeight: 667 }),
      523
    );
    // Tablet 768px: 660 + 20 = 680
    assert.equal(
      computeVideoRadarFallbackRowHeightPx({ viewportWidth: 768, viewportHeight: 900 }),
      680
    );
    // Desktop 1440px: 640 + 20 = 660
    assert.equal(
      computeVideoRadarFallbackRowHeightPx({ viewportWidth: 1440, viewportHeight: 900 }),
      660
    );
  });
});
