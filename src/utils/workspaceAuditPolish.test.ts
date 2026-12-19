import test from 'node:test';
import assert from 'node:assert/strict';
import {
  dedupeCreatorNicheLabels,
  formatRepurposeBrandVoice,
} from './workspaceAuditPolish';
import {
  clearVideoRadarThumbCacheForTests,
  recordFailedRadarThumbShortcode,
  resolveInitialCardThumbState,
  resolveVideoRadarThumbPlan,
} from './videoRadarThumbCache';

test('formatRepurposeBrandVoice handles empty, generic, bio sentences, and real brand names cleanly', () => {
  assert.equal(formatRepurposeBrandVoice('').phrase, 'your creator voice');
  assert.equal(formatRepurposeBrandVoice('your creator').phrase, 'your creator voice');
  assert.equal(formatRepurposeBrandVoice('My Workspace').phrase, 'your creator voice');
  assert.equal(
    formatRepurposeBrandVoice(
      'Creator breaking down camera craft, lighting, and high-retention editing'
    ).phrase,
    'your creator voice'
  );
  assert.equal(formatRepurposeBrandVoice('Alex Rivera').phrase, "Alex Rivera's voice");
  assert.equal(formatRepurposeBrandVoice('Chris').phrase, "Chris' voice");
});

test('dedupeCreatorNicheLabels eliminates overlapping canonical preset duplicates while preserving distinct niches', () => {
  assert.deepEqual(
    dedupeCreatorNicheLabels(
      ['Filmmaking & Visual Craft'],
      ['Filmmaking & Video', 'Visual Storytelling']
    ),
    ['Filmmaking & Video', 'Visual Storytelling']
  );

  assert.deepEqual(
    dedupeCreatorNicheLabels(
      ['Fitness & Nutrition'],
      ['Fitness & Strength', 'Nutrition & Habits']
    ),
    ['Fitness & Strength', 'Nutrition & Habits']
  );

  assert.deepEqual(
    dedupeCreatorNicheLabels(['AI & Tech'], ['Visual Storytelling']),
    ['AI & Tech', 'Visual Storytelling']
  );
});

test('resolveVideoRadarThumbPlan avoids redundant ?fresh=1 retries and caches failed shortcodes across remounts', () => {
  clearVideoRadarThumbCacheForTests();

  const proxyOnlyPlan = resolveVideoRadarThumbPlan({
    shortcode: 'DEAD123',
    thumb_r2_url: null,
    thumb_proxy_url: '/api/reels/DEAD123/thumb',
  });
  assert.equal(proxyOnlyPlan.primaryThumbUrl, '/api/reels/DEAD123/thumb');
  assert.equal(proxyOnlyPlan.fallbackThumbUrl, null);

  recordFailedRadarThumbShortcode('DEAD123');
  const remountState = resolveInitialCardThumbState({
    shortcode: 'DEAD123',
    primaryThumbUrl: proxyOnlyPlan.primaryThumbUrl,
    fallbackThumbUrl: proxyOnlyPlan.fallbackThumbUrl,
    thumbRetryVersion: 0,
  });
  assert.equal(remountState.thumbFailed, true);

  // Explicit manual retry resets failed state
  const manualRetryState = resolveInitialCardThumbState({
    shortcode: 'DEAD123',
    primaryThumbUrl: proxyOnlyPlan.primaryThumbUrl,
    fallbackThumbUrl: proxyOnlyPlan.fallbackThumbUrl,
    thumbRetryVersion: 1,
  });
  assert.equal(manualRetryState.thumbFailed, false);
});
