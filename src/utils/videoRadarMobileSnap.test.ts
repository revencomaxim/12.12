import assert from 'node:assert/strict';
import test from 'node:test';
import {
  computeMobileCenterSnapTarget,
  MOBILE_SNAP_BOTTOM_FREE_ZONE_PX,
  MOBILE_SNAP_TOP_FREE_ZONE_PX,
} from './videoRadarMobileSnap';

test('computeMobileCenterSnapTarget leaves Stop-0 top zone and bottom footer free of snapping', () => {
  const cards = [{ shortcode: 'C1', top: 180, height: 640 }];

  assert.equal(
    computeMobileCenterSnapTarget({
      scrollTop: MOBILE_SNAP_TOP_FREE_ZONE_PX,
      viewportHeight: 844,
      scrollHeight: 4000,
      headerHidden: false,
      headerHeightPx: 106,
      bottomDockHeightPx: 64,
      cards,
    }),
    null,
    'Must not hijack scroll while resting inside Stop-0 top controls zone'
  );

  assert.equal(
    computeMobileCenterSnapTarget({
      scrollTop: 4000 - 844 - MOBILE_SNAP_BOTTOM_FREE_ZONE_PX + 10,
      viewportHeight: 844,
      scrollHeight: 4000,
      headerHidden: true,
      headerHeightPx: 106,
      bottomDockHeightPx: 116,
      cards,
    }),
    null,
    'Must not hijack scroll while resting near bottom endcap footer'
  );
});

test('computeMobileCenterSnapTarget centers mostly-visible card in usable viewport above bottom dock & Filters pill', () => {
  // Viewport 844px, headerHidden=true -> usableTop=0, bottomDock=116 -> usableBottom=728, usableCenterY=364.
  // Card height 640 -> centered top should be 364 - 320 = 44.
  // Current card top = 124 (center 444, deltaY = +80px downward scroll needed).
  const snap = computeMobileCenterSnapTarget({
    scrollTop: 900,
    viewportHeight: 844,
    scrollHeight: 4000,
    headerHidden: true,
    headerHeightPx: 106,
    bottomDockHeightPx: 116,
    cards: [
      { shortcode: 'C1', top: -540, height: 640 },
      { shortcode: 'C2', top: 124, height: 640 },
      { shortcode: 'C3', top: 790, height: 640 },
    ],
  });

  assert.ok(snap, 'Should snap C2 to centered framing');
  assert.equal(snap.shortcode, 'C2');
  assert.equal(snap.deltaY, 80);
  assert.equal(snap.nextScrollTop, 980);
});

test('computeMobileCenterSnapTarget respects visible sticky header on scroll-up and honors deadzone', () => {
  // headerHidden=false, headerHeightPx=104, bottomDock=116 -> usableTop=104, usableBottom=728, usableCenterY=416.
  // Card C2 already within 10px deadzone (center=424 -> delta=+8px) -> returns null.
  assert.equal(
    computeMobileCenterSnapTarget({
      scrollTop: 850,
      viewportHeight: 844,
      scrollHeight: 4000,
      headerHidden: false,
      headerHeightPx: 104,
      bottomDockHeightPx: 116,
      cards: [{ shortcode: 'C2', top: 104, height: 640 }],
    }),
    null
  );

  // Card C2 off-center by -60px -> snaps upward cleanly without moving past 0
  const snapUp = computeMobileCenterSnapTarget({
    scrollTop: 850,
    viewportHeight: 844,
    scrollHeight: 4000,
    headerHidden: false,
    headerHeightPx: 104,
    bottomDockHeightPx: 116,
    cards: [{ shortcode: 'C2', top: 36, height: 640 }],
  });
  assert.ok(snapUp);
  assert.equal(snapUp.shortcode, 'C2');
  assert.equal(snapUp.deltaY, -60);
  assert.equal(snapUp.nextScrollTop, 790);
});

test('computeMobileCenterSnapTarget ignores barely-visible cards (< 35% visible)', () => {
  const snap = computeMobileCenterSnapTarget({
    scrollTop: 500,
    viewportHeight: 844,
    scrollHeight: 4000,
    headerHidden: true,
    headerHeightPx: 104,
    bottomDockHeightPx: 116,
    cards: [{ shortcode: 'PEEK', top: 610, height: 640 }],
  });
  assert.equal(snap, null);
});
