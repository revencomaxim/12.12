import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_ROOT_LOCATION,
  formatMobileLocationTitle,
  getMobileBackButtonLabel,
  MobileNavLocation,
  normalizeStudioTab,
  pushMobileNavLocation,
  resolveMobileBackTarget,
  sameMobileLocation,
} from './mobileNavUtils.ts';

test('sameMobileLocation compares tab, subView, and itemId accurately', () => {
  assert.equal(
    sameMobileLocation({ tab: 'studio', subView: 'editor', itemId: 's1' }, { tab: 'studio', subView: 'editor', itemId: 's1' }),
    true
  );
  assert.equal(
    sameMobileLocation({ tab: 'studio', subView: 'overview' }, { tab: 'studio', subView: 'editor' }),
    false
  );
});

test('normalizeStudioTab coerces removed legacy scenes and director tabs onto aiboard', () => {
  assert.equal(DEFAULT_ROOT_LOCATION.tab, 'aiboard');
  assert.equal(normalizeStudioTab('scenes'), 'aiboard');
  assert.equal(normalizeStudioTab('director'), 'aiboard');
  assert.equal(normalizeStudioTab('videoradar'), 'videoradar');
});

test('pushMobileNavLocation deduplicates consecutive identical entries and caps history length', () => {
  let stack: MobileNavLocation[] = [];
  stack = pushMobileNavLocation(stack, { tab: 'aiboard' });
  stack = pushMobileNavLocation(stack, { tab: 'aiboard' });
  assert.equal(stack.length, 1);

  stack = pushMobileNavLocation(stack, { tab: 'videoradar' });
  stack = pushMobileNavLocation(stack, { tab: 'studio', subView: 'overview' });
  assert.equal(stack.length, 3);
});

test('resolveMobileBackTarget navigates from Script Editor -> Studio Overview -> prior tab -> AI Agent Board', () => {
  const history: MobileNavLocation[] = [
    { tab: 'aiboard' },
    { tab: 'schedule' },
    { tab: 'studio', subView: 'overview' },
  ];

  const step1 = resolveMobileBackTarget(history, {
    tab: 'studio',
    subView: 'editor',
    itemId: 'script-31',
  });
  assert.equal(step1.canGoBack, true);
  assert.deepEqual(step1.target, { tab: 'studio', subView: 'overview' });
  assert.equal(
    getMobileBackButtonLabel(history, { tab: 'studio', subView: 'editor', itemId: 'script-31' }),
    'Back to Studio'
  );

  const step2 = resolveMobileBackTarget(step1.nextStack, step1.target!);
  assert.equal(step2.canGoBack, true);
  assert.deepEqual(step2.target, { tab: 'schedule' });

  const step3 = resolveMobileBackTarget(step2.nextStack, step2.target!);
  assert.equal(step3.canGoBack, true);
  assert.deepEqual(step3.target, { tab: 'aiboard' });

  const step4 = resolveMobileBackTarget(step3.nextStack, step3.target!);
  assert.equal(step4.canGoBack, false);
  assert.equal(step4.target, null);
});

test('every non-root page goes back cleanly to AI Agent Board when stack is empty', () => {
  const tabs = [
    'videoradar',
    'studio',
    'schedule',
    'analyzer',
    'performance',
    'profile',
    'system-status',
  ] as const;

  for (const tab of tabs) {
    const res = resolveMobileBackTarget([], { tab });
    assert.equal(res.canGoBack, true, `Expected ${tab} to allow going back`);
    assert.deepEqual(res.target, { tab: 'aiboard' });
    assert.equal(getMobileBackButtonLabel([], { tab }), 'Back to AI Agent Board');
  }
});

test('formatMobileLocationTitle renders updated descriptive header labels', () => {
  assert.equal(formatMobileLocationTitle({ tab: 'aiboard' }), 'AI Agent Board');
  assert.equal(formatMobileLocationTitle({ tab: 'profile' }), 'Profile & Brand DNA');
  assert.equal(formatMobileLocationTitle({ tab: 'performance' }), 'My Channel');
  assert.equal(formatMobileLocationTitle({ tab: 'studio', subView: 'editor' }), 'Writing Script');
  assert.equal(formatMobileLocationTitle({ tab: 'studio', subView: 'overview' }), 'Studio Overview');
});
