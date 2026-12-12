import test from 'node:test';
import assert from 'node:assert/strict';
import { computeAutoResizeHeight } from './autoResizeUtils';

test('computeAutoResizeHeight expands smoothly between minHeight and maxHeight', () => {
  assert.deepEqual(
    computeAutoResizeHeight({ scrollHeight: 24, minHeight: 38, maxHeight: 280 }),
    { heightPx: 38, overflowY: 'hidden' }
  );

  assert.deepEqual(
    computeAutoResizeHeight({ scrollHeight: 142.4, minHeight: 38, maxHeight: 280 }),
    { heightPx: 143, overflowY: 'hidden' }
  );

  assert.deepEqual(
    computeAutoResizeHeight({ scrollHeight: 280, minHeight: 38, maxHeight: 280 }),
    { heightPx: 280, overflowY: 'hidden' }
  );

  assert.deepEqual(
    computeAutoResizeHeight({ scrollHeight: 410, minHeight: 38, maxHeight: 280 }),
    { heightPx: 280, overflowY: 'auto' }
  );
});

test('computeAutoResizeHeight handles non-finite or reversed bounds safely', () => {
  assert.deepEqual(
    computeAutoResizeHeight({ scrollHeight: Number.NaN, minHeight: 40, maxHeight: 200 }),
    { heightPx: 40, overflowY: 'hidden' }
  );

  assert.deepEqual(
    computeAutoResizeHeight({ scrollHeight: 150, minHeight: 120, maxHeight: 80 }),
    { heightPx: 120, overflowY: 'auto' }
  );
});
