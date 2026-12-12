import test from 'node:test';
import assert from 'node:assert/strict';
import { createGuestTokenStore } from './guestAuthRoutes.ts';
import { GUEST_MAX_DURATION_MS } from '../utils/guestSessionUtils.ts';

test('guest token store issues tokens strictly capped at 30 minutes', () => {
  const store = createGuestTokenStore('test-secret-key-for-unit-tests');
  const issuedAt = 1_700_000_000_000;
  const { token, payload } = store.issueToken(issuedAt);

  assert.equal(payload.iat, issuedAt);
  assert.equal(payload.exp, issuedAt + GUEST_MAX_DURATION_MS);

  const validAtStart = store.verifyToken(token, issuedAt);
  assert.equal(validAtStart.valid, true);
  assert.equal(validAtStart.expired, false);

  const validAt29Min = store.verifyToken(token, issuedAt + 29 * 60 * 1000);
  assert.equal(validAt29Min.valid, true);

  const expiredAt30Min = store.verifyToken(token, issuedAt + GUEST_MAX_DURATION_MS);
  assert.equal(expiredAt30Min.valid, false);
  assert.equal(expiredAt30Min.expired, true);
});

test('guest token store rejects tampered tokens and revoked tokens', () => {
  const store = createGuestTokenStore('test-secret-key-for-unit-tests');
  const issuedAt = 1_700_000_000_000;
  const { token } = store.issueToken(issuedAt);

  const [payloadB64, sigB64] = token.split('.');
  const forgedPayload = Buffer.from(
    JSON.stringify({ gid: 'forged', iat: issuedAt, exp: issuedAt + 60 * 60 * 1000 }),
    'utf8'
  ).toString('base64url');
  assert.equal(store.verifyToken(`${forgedPayload}.${sigB64}`, issuedAt).valid, false);
  assert.equal(store.verifyToken(`${payloadB64}.bad-sig`, issuedAt).valid, false);

  store.revokeToken(token, issuedAt + 1000);
  const afterLogout = store.verifyToken(token, issuedAt + 2000);
  assert.equal(afterLogout.valid, false);
  assert.equal(afterLogout.revoked, true);
});
