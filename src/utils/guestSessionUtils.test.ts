import test from 'node:test';
import assert from 'node:assert/strict';
import {
  GUEST_MAX_DURATION_MS,
  GUEST_WARNING_THRESHOLD_MS,
  clampGuestExpiry,
  formatGuestCountdown,
  getGuestRemainingMs,
  isGuestSessionExpired,
  isGuestSessionWarning,
  parseCookieValue,
} from './guestSessionUtils';

test('GUEST_MAX_DURATION_MS is strictly 30 minutes', () => {
  assert.equal(GUEST_MAX_DURATION_MS, 30 * 60 * 1000);
  assert.equal(GUEST_WARNING_THRESHOLD_MS, 5 * 60 * 1000);
});

test('clampGuestExpiry never allows duration beyond 30 minutes', () => {
  const issued = 1_700_000_000_000;
  assert.equal(clampGuestExpiry(issued), issued + GUEST_MAX_DURATION_MS);
  assert.equal(clampGuestExpiry(issued, issued + 60 * 60 * 1000), issued + GUEST_MAX_DURATION_MS);
  assert.equal(clampGuestExpiry(issued, issued + 10 * 60 * 1000), issued + 10 * 60 * 1000);
  assert.equal(clampGuestExpiry(issued, issued - 5000), issued);
});

test('getGuestRemainingMs computes bounded remaining milliseconds', () => {
  const issued = 1_700_000_000_000;
  const expires = issued + GUEST_MAX_DURATION_MS;
  assert.equal(getGuestRemainingMs(expires, issued), GUEST_MAX_DURATION_MS);
  assert.equal(getGuestRemainingMs(expires, issued + 120_000), 28 * 60 * 1000);
  assert.equal(getGuestRemainingMs(expires, expires), 0);
  assert.equal(getGuestRemainingMs(expires, expires + 10_000), 0);
  // Caps even if an inflated expiry is passed
  assert.equal(getGuestRemainingMs(issued + 99 * 60 * 1000, issued), GUEST_MAX_DURATION_MS);
  assert.equal(getGuestRemainingMs(Number.NaN, issued), 0);
});

test('isGuestSessionExpired detects expiry accurately', () => {
  const expires = 2_000_000;
  assert.equal(isGuestSessionExpired(expires, expires - 1), false);
  assert.equal(isGuestSessionExpired(expires, expires), true);
  assert.equal(isGuestSessionExpired(expires, expires + 500), true);
  assert.equal(isGuestSessionExpired(Number.NaN, expires), true);
});

test('isGuestSessionWarning activates only in final 5 minutes', () => {
  assert.equal(isGuestSessionWarning(GUEST_WARNING_THRESHOLD_MS + 1), false);
  assert.equal(isGuestSessionWarning(GUEST_WARNING_THRESHOLD_MS), true);
  assert.equal(isGuestSessionWarning(60_000), true);
  assert.equal(isGuestSessionWarning(0), false);
});

test('formatGuestCountdown formats MM:SS cleanly', () => {
  assert.equal(formatGuestCountdown(GUEST_MAX_DURATION_MS), '30:00');
  assert.equal(formatGuestCountdown(29 * 60 * 1000 + 59 * 1000), '29:59');
  assert.equal(formatGuestCountdown(5 * 60 * 1000), '05:00');
  assert.equal(formatGuestCountdown(4_200), '00:05');
  assert.equal(formatGuestCountdown(0), '00:00');
  assert.equal(formatGuestCountdown(-250), '00:00');
});

test('parseCookieValue extracts cookie safely without partial key collisions', () => {
  const header = 'foo=bar; cutline_guest_session_extra=wrong; cutline_guest_session=tok%2E123; baz=1';
  assert.equal(parseCookieValue(header, 'cutline_guest_session'), 'tok.123');
  assert.equal(parseCookieValue(header, 'missing'), null);
  assert.equal(parseCookieValue(undefined, 'cutline_guest_session'), null);
});
