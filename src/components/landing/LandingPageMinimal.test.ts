import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import {
  LANDING_FEATURES,
  LANDING_HERO_HEADLINE,
  PENDING_CHECKOUT_STORAGE_KEY,
  buildSubscriptionLookupKey,
  clearPendingCheckoutPlan,
  countWords,
  formatPendingPlanContinueBadge,
  getCircularSlotOffset,
  getCompactPricingCards,
  getVisibleFeatureSlots,
  readPendingCheckoutPlan,
  savePendingCheckoutPlan,
  stepFeatureIndex,
} from '../../utils/landingMinimalModel.ts';
import {
  PUBLIC_PLANS,
  PUBLIC_PLAN_ORDER,
  getPublicPlanDisplayPrice,
} from '../../utils/publicPricingCatalog.ts';

const ROOT_DIR = path.resolve(import.meta.dirname, '../../..');

test('hero text word count is strictly <= 10 words and every 3-split feature caption is <= 5 words', () => {
  const heroWords = countWords(LANDING_HERO_HEADLINE);
  assert.ok(heroWords > 0 && heroWords <= 10, `Hero headline must be <= 10 words, got ${heroWords}`);

  assert.equal(LANDING_FEATURES.length, 5);
  for (const feature of LANDING_FEATURES) {
    const captionWords = countWords(feature.caption);
    assert.ok(
      captionWords > 0 && captionWords <= 5,
      `Feature "${feature.title}" caption "${feature.caption}" must be <= 5 words, got ${captionWords}`
    );
  }
});

test('3-split feature rotation wraps endlessly forward (0->1->2->3->4->0) and backward (0->4)', () => {
  const total = LANDING_FEATURES.length;
  assert.equal(total, 5);

  // Forward wrap loop
  let idx = 0;
  const forwardSequence: number[] = [idx];
  for (let i = 0; i < total; i += 1) {
    idx = stepFeatureIndex(idx, 1, total);
    forwardSequence.push(idx);
  }
  assert.deepEqual(forwardSequence, [0, 1, 2, 3, 4, 0]);

  // Backward wrap from 0 -> 4
  assert.equal(stepFeatureIndex(0, -1, total), 4);
  assert.equal(stepFeatureIndex(4, -1, total), 3);

  // Visible 3-split slots: Left (prev), Center (active), Right (next)
  assert.deepEqual(getVisibleFeatureSlots(0, total), { prevIndex: 4, activeIndex: 0, nextIndex: 1 });
  assert.deepEqual(getVisibleFeatureSlots(1, total), { prevIndex: 0, activeIndex: 1, nextIndex: 2 });
  assert.deepEqual(getVisibleFeatureSlots(4, total), { prevIndex: 3, activeIndex: 4, nextIndex: 0 });

  // Shortest circular offsets for smooth CSS positioning
  assert.equal(getCircularSlotOffset(4, 0, total), -1);
  assert.equal(getCircularSlotOffset(0, 0, total), 0);
  assert.equal(getCircularSlotOffset(1, 0, total), 1);
  assert.equal(getCircularSlotOffset(0, 4, total), 1);
});

test('every compact pricing card matches publicPricingCatalog EUR values exactly for monthly and yearly cycles', () => {
  for (const cycle of ['monthly', 'yearly'] as const) {
    const cards = getCompactPricingCards(cycle);
    assert.deepEqual(
      cards.map((c) => c.tier),
      PUBLIC_PLAN_ORDER
    );

    for (const card of cards) {
      const catalogPlan = PUBLIC_PLANS[card.tier];
      const catalogPrice = getPublicPlanDisplayPrice(card.tier, cycle);
      assert.equal(card.name, catalogPlan.name);
      assert.equal(card.primaryPrice, catalogPrice.primaryPrice);
      assert.equal(card.periodSuffix, catalogPrice.periodSuffix);
      assert.equal(card.featured, Boolean(catalogPlan.featured));
      assert.ok(card.primaryPrice.startsWith('€'), `EUR price expected for ${card.tier}`);
    }
  }
});

test('pending checkout plan storage & lookup keys support 1-2 click Stripe EUR checkout cleanly', () => {
  const store = new Map<string, string>();
  const mockStorage: Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> = {
    getItem: (key) => store.get(key) ?? null,
    setItem: (key, val) => {
      store.set(key, val);
    },
    removeItem: (key) => {
      store.delete(key);
    },
  };

  assert.equal(buildSubscriptionLookupKey('starter', 'monthly'), 'starter_monthly');
  assert.equal(buildSubscriptionLookupKey('pro', 'yearly'), 'pro_yearly');
  assert.equal(buildSubscriptionLookupKey('studio', 'monthly'), 'studio_monthly');

  assert.equal(formatPendingPlanContinueBadge('starter', 'monthly'), 'Starter — €19/mo billed monthly');
  assert.equal(formatPendingPlanContinueBadge('pro', 'yearly'), 'Creator Pro — €32/mo billed yearly');

  // Paid plan saves pending checkout record
  savePendingCheckoutPlan('pro', 'yearly', mockStorage);
  assert.ok(store.has(PENDING_CHECKOUT_STORAGE_KEY));
  const pending = readPendingCheckoutPlan(mockStorage);
  assert.equal(pending?.tier, 'pro');
  assert.equal(pending?.billingCycle, 'yearly');

  // Free plan clears pending paid checkout record
  savePendingCheckoutPlan('free', 'yearly', mockStorage);
  assert.equal(readPendingCheckoutPlan(mockStorage), null);

  // Explicit clear
  savePendingCheckoutPlan('starter', 'monthly', mockStorage);
  assert.equal(readPendingCheckoutPlan(mockStorage)?.tier, 'starter');
  clearPendingCheckoutPlan(mockStorage);
  assert.equal(readPendingCheckoutPlan(mockStorage), null);
});

test('LandingPage.tsx and FeatureSplitCarousel.tsx use zero heavy animation/3D libraries and zero canvas elements', () => {
  for (const relPath of [
    'src/components/landing/LandingPage.tsx',
    'src/components/landing/FeatureSplitCarousel.tsx',
  ]) {
    const src = fs.readFileSync(path.join(ROOT_DIR, relPath), 'utf8');
    assert.doesNotMatch(src, /framer-motion|from ['"]motion|gsap|lottie|three/i);
    assert.doesNotMatch(src, /<canvas\b/i);
    assert.doesNotMatch(src, /\$\d/);
  }
});
