import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import http from 'node:http';
import {
  DISPOSABLE_EMAIL_DOMAINS,
  EmailVerificationRequiredError,
  STARTER_GRANT_THROTTLED_MESSAGE,
  checkSignupGuardRateLimit,
  evaluateAndRecordFreeStarterGrantForIp,
  getUserStarterGrantThrottleState,
  isDisposableEmail,
  isUserEmailVerifiedForCredits,
  resetSignupAbuseGuardForTests,
  verifyTurnstileToken,
} from './signupAbuseGuard.ts';
import {
  InMemoryCreditStore,
  getUserWallet,
  withCredits,
} from './creditsService.ts';
import { createCreditMeterMiddleware } from './creditMeterMiddleware.ts';
import { createStripeBillingRouter } from './stripeBillingService.ts';
import {
  clearSupabaseTokenCacheForTests,
  setSupabaseTokenVerifierForTests,
  type AuthenticatedUser,
} from '../src/lib/supabaseAdmin.ts';

async function withServer(
  app: express.Express,
  fn: (baseUrl: string) => Promise<void>
): Promise<void> {
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address();
  assert.ok(addr && typeof addr !== 'string');
  const baseUrl = `http://127.0.0.1:${addr.port}`;
  try {
    await fn(baseUrl);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}

test('isDisposableEmail blocks throwaway domains and subdomains while allowing legitimate providers', () => {
  assert.ok(DISPOSABLE_EMAIL_DOMAINS.size >= 60, 'Expected at least 60 disposable domains');

  // Blocked throwaway domains + subdomains + case-insensitivity
  assert.equal(isDisposableEmail('creator@mailinator.com'), true);
  assert.equal(isDisposableEmail('TEST@GUERRILLAMAIL.COM'), true);
  assert.equal(isDisposableEmail('foo@10minutemail.com'), true);
  assert.equal(isDisposableEmail('bar@yopmail.com'), true);
  assert.equal(isDisposableEmail('nested@sub.yopmail.com'), true);
  assert.equal(isDisposableEmail('temp@temp-mail.org'), true);
  assert.equal(isDisposableEmail('spam@sharklasers.com'), true);
  assert.equal(isDisposableEmail('throw@trashmail.com'), true);
  assert.equal(isDisposableEmail('drop@maildrop.cc'), true);

  // Legitimate consumer & custom business domains NEVER blocked
  const allowedEmails = [
    'alex@gmail.com',
    'alex@googlemail.com',
    'alex@icloud.com',
    'alex@outlook.com',
    'alex@hotmail.com',
    'alex@live.com',
    'alex@yahoo.com',
    'alex@proton.me',
    'alex@protonmail.com',
    'alex@gmx.de',
    'alex@web.de',
    'alex@t-online.de',
    'maxim@youtumax.com',
    'producer@acmecreativestudio.io',
  ];
  for (const email of allowedEmails) {
    assert.equal(isDisposableEmail(email), false, `Should allow legitimate email: ${email}`);
  }
});

test('per-IP free starter wallet throttle grants 30 cr for first 3 new wallets, 0 cr on 4th, and never throttles owners or paid top-ups', async () => {
  resetSignupAbuseGuardForTests();
  const store = new InMemoryCreditStore();
  const now = new Date('2026-12-21T12:00:00.000Z');
  const ip = '203.0.113.42';

  const w1 = await getUserWallet({ userId: 'ip-u1', email: 'u1@gmail.com', clientIp: ip, now, store });
  const w2 = await getUserWallet({ userId: 'ip-u2', email: 'u2@gmail.com', clientIp: ip, now, store });
  const w3 = await getUserWallet({ userId: 'ip-u3', email: 'u3@gmail.com', clientIp: ip, now, store });
  assert.equal(w1.totalCredits, 30);
  assert.equal(w2.totalCredits, 30);
  assert.equal(w3.totalCredits, 30);

  // Re-fetching existing user wallet does NOT consume an extra slot
  const w1Again = await getUserWallet({ userId: 'ip-u1', email: 'u1@gmail.com', clientIp: ip, now, store });
  assert.equal(w1Again.totalCredits, 30);

  // 4th distinct new free wallet from same IP within 24h gets 0 cr + starterGrantThrottled: true
  const w4 = await getUserWallet({ userId: 'ip-u4', email: 'u4@gmail.com', clientIp: ip, now, store });
  assert.equal(w4.totalCredits, 0);
  assert.equal(w4.topupCredits, 0);
  const throttleState = getUserStarterGrantThrottleState('ip-u4', now.getTime());
  assert.equal(throttleState.starterGrantThrottled, true);
  assert.equal(throttleState.starterGrantNotice, STARTER_GRANT_THROTTLED_MESSAGE);

  // Paid top-up grant still works normally for the throttled account
  const topupRes = await store.grantTopupCredits({
    userId: 'ip-u4',
    credits: 250,
    idempotencyKey: 'topup_u4_paid_1',
    now,
  });
  assert.equal(topupRes.wallet.totalCredits, 250);

  // Owner email from the same throttled IP is NEVER throttled
  const ownerEnv = { OWNER_UNLIMITED_EMAILS: 'owner@youtumax.com' };
  const ownerWallet = await getUserWallet({
    userId: 'ip-owner',
    email: 'owner@youtumax.com',
    clientIp: ip,
    now,
    store,
    env: ownerEnv,
  });
  assert.equal(ownerWallet.isUnlimitedOwner, true);
  assert.equal(ownerWallet.totalCredits, 30);

  // Different IP gets fresh 30 cr
  const otherIpWallet = await getUserWallet({
    userId: 'ip-u5',
    email: 'u5@gmail.com',
    clientIp: '198.51.100.9',
    now,
    store,
  });
  assert.equal(otherIpWallet.totalCredits, 30);

  // After 24h window expires, the original IP can grant 30 cr again
  const nextDay = new Date(now.getTime() + 24 * 60 * 60 * 1000 + 1000);
  const nextDayEval = evaluateAndRecordFreeStarterGrantForIp({
    ip,
    userId: 'ip-u6',
    nowMs: nextDay.getTime(),
  });
  assert.equal(nextDayEval.allowed, true);
  assert.equal(nextDayEval.grantedStarterCredits, 30);
});

test('verifyTurnstileToken cleanly bypasses when secret is unset and validates when configured', async () => {
  const bypassRes = await verifyTurnstileToken({ token: '', secretKey: '' });
  assert.equal(bypassRes.verified, true);
  assert.equal(bypassRes.bypassed, true);

  const missingTokenRes = await verifyTurnstileToken({
    token: '',
    secretKey: 'test-secret',
  });
  assert.equal(missingTokenRes.verified, false);
  assert.equal(missingTokenRes.bypassed, false);

  const okRes = await verifyTurnstileToken({
    token: 'valid-token',
    remoteIp: '203.0.113.10',
    secretKey: 'test-secret',
    fetchImpl: (async () =>
      new Response(JSON.stringify({ success: true }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })) as typeof fetch,
  });
  assert.equal(okRes.verified, true);
  assert.equal(okRes.bypassed, false);

  const failedRes = await verifyTurnstileToken({
    token: 'bad-token',
    secretKey: 'test-secret',
    fetchImpl: (async () =>
      new Response(JSON.stringify({ success: false, 'error-codes': ['invalid-input-response'] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })) as typeof fetch,
  });
  assert.equal(failedRes.verified, false);
  assert.equal(failedRes.bypassed, false);
});

test('email verification gate blocks unverified Free email users at $0 cost in withCredits and creditMeterMiddleware while allowing verified, Google OAuth, paid, and owner users', async () => {
  resetSignupAbuseGuardForTests();
  const store = new InMemoryCreditStore();
  let aiInvocations = 0;

  // 1. Unverified Free email user -> withCredits throws HTTP 403 EmailVerificationRequiredError BEFORE running AI or deducting credits
  await assert.rejects(
    async () => {
      await withCredits(
        {
          userId: 'unverified-free-1',
          email: 'unverified@gmail.com',
          emailVerified: false,
          provider: 'email',
        },
        'script_generate',
        async () => {
          aiInvocations += 1;
          return { ok: true };
        },
        { store }
      );
    },
    (err: unknown) => {
      assert.ok(err instanceof EmailVerificationRequiredError);
      assert.equal(err.httpStatus, 403);
      assert.equal(err.code, 'EMAIL_VERIFICATION_REQUIRED');
      return true;
    }
  );
  assert.equal(aiInvocations, 0, 'AI executor must NEVER be invoked for unverified Free email user');
  const untouchedWallet = await getUserWallet({ userId: 'unverified-free-1', store });
  assert.equal(untouchedWallet.totalCredits, 30, 'Free starter credits must remain untouched');

  // 2. Verified email user -> succeeds and deducts 5 cr
  const verifiedOut = await withCredits(
    {
      userId: 'verified-free-1',
      email: 'verified@gmail.com',
      emailVerified: true,
      provider: 'email',
    },
    'script_generate',
    async () => {
      aiInvocations += 1;
      return { script: 'ready' };
    },
    { store }
  );
  assert.equal(verifiedOut.result.script, 'ready');
  assert.equal(aiInvocations, 1);
  assert.equal((await getUserWallet({ userId: 'verified-free-1', store })).totalCredits, 25);

  // 3. Google OAuth user (even if email_verified flag omitted/false) -> treated as verified and succeeds
  assert.equal(
    isUserEmailVerifiedForCredits({ email_verified: false, provider: 'google' }),
    true
  );
  await withCredits(
    {
      userId: 'oauth-free-1',
      email: 'oauth@gmail.com',
      emailVerified: false,
      provider: 'google',
    },
    'script_generate',
    async () => {
      aiInvocations += 1;
      return { ok: true };
    },
    { store }
  );
  assert.equal(aiInvocations, 2);

  // 4. Unverified user who purchased a Stripe top-up pack -> allowed to spend paid credits
  await store.grantTopupCredits({
    userId: 'unverified-paid-topup',
    credits: 250,
    idempotencyKey: 'topup_paid_1',
  });
  await withCredits(
    {
      userId: 'unverified-paid-topup',
      email: 'buyer@gmail.com',
      emailVerified: false,
      provider: 'email',
    },
    'script_generate',
    async () => {
      aiInvocations += 1;
      return { ok: true };
    },
    { store }
  );
  assert.equal(aiInvocations, 3);

  // 5. HTTP middleware test on Express Adapt (POST /api/scripts/generate-from-brief)
  let routeHandlerCalled = 0;
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    const authReq = req as express.Request & { user?: AuthenticatedUser };
    const isVerified = req.header('x-test-verified') === 'true';
    authReq.user = {
      uid: isVerified ? 'http-verified-u' : 'http-unverified-u',
      id: isVerified ? 'http-verified-u' : 'http-unverified-u',
      email: isVerified ? 'v@gmail.com' : 'u@gmail.com',
      email_verified: isVerified,
      is_anonymous: false,
      provider: 'email',
    };
    next();
  });
  app.use(createCreditMeterMiddleware({ store }));
  app.post('/api/scripts/generate-from-brief', (_req, res) => {
    routeHandlerCalled += 1;
    res.json({ ok: true, title: 'Generated Script' });
  });

  await withServer(app, async (baseUrl) => {
    const blockedRes = await fetch(`${baseUrl}/api/scripts/generate-from-brief`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-test-verified': 'false' },
      body: JSON.stringify({ mode: 'express', topic: '3 lighting hacks' }),
    });
    assert.equal(blockedRes.status, 403);
    const blockedJson = (await blockedRes.json()) as { error?: string; code?: string };
    assert.equal(blockedJson.code, 'EMAIL_VERIFICATION_REQUIRED');
    assert.equal(blockedJson.error, 'EMAIL_VERIFICATION_REQUIRED');
    assert.equal(routeHandlerCalled, 0, 'Route handler must NOT run when email is unverified');

    const okRes = await fetch(`${baseUrl}/api/scripts/generate-from-brief`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-test-verified': 'true' },
      body: JSON.stringify({ mode: 'express', topic: '3 lighting hacks' }),
    });
    assert.equal(okRes.status, 200);
    assert.equal(routeHandlerCalled, 1);
  });
});

test('/api/billing/status exposes starterGrantThrottled on 4th new Free wallet from same IP and signup guard rate limit enforces cap', async () => {
  resetSignupAbuseGuardForTests();
  clearSupabaseTokenCacheForTests();
  const store = new InMemoryCreditStore();

  setSupabaseTokenVerifierForTests(async (token) => ({
    uid: `user-${token}`,
    id: `user-${token}`,
    email: `${token}@gmail.com`,
    email_verified: true,
    is_anonymous: false,
    provider: 'email',
  }));

  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json());
  app.use('/api/billing', createStripeBillingRouter({ store }));

  try {
    await withServer(app, async (baseUrl) => {
      const fetchStatus = async (token: string) => {
        const res = await fetch(`${baseUrl}/api/billing/status`, {
          headers: {
            Authorization: `Bearer ${token}`,
            'X-Forwarded-For': '198.51.100.77',
          },
        });
        assert.equal(res.status, 200);
        return (await res.json()) as {
          wallet: { totalCredits: number };
          starterGrantThrottled: boolean;
          starterGrantNotice: string | null;
          emailVerified: boolean;
        };
      };

      const s1 = await fetchStatus('acct1');
      const s2 = await fetchStatus('acct2');
      const s3 = await fetchStatus('acct3');
      const s4 = await fetchStatus('acct4');

      assert.equal(s1.wallet.totalCredits, 30);
      assert.equal(s1.starterGrantThrottled, false);
      assert.equal(s2.wallet.totalCredits, 30);
      assert.equal(s3.wallet.totalCredits, 30);
      assert.equal(s4.wallet.totalCredits, 0);
      assert.equal(s4.starterGrantThrottled, true);
      assert.equal(s4.starterGrantNotice, STARTER_GRANT_THROTTLED_MESSAGE);
      assert.equal(s4.emailVerified, true);
    });
  } finally {
    setSupabaseTokenVerifierForTests(null);
    clearSupabaseTokenCacheForTests();
  }

  // Verify signup guard IP rate limit kicks in after maxRequests
  const rateIp = '192.0.2.55';
  for (let i = 0; i < 3; i += 1) {
    assert.equal(checkSignupGuardRateLimit({ ip: rateIp, maxRequests: 3 }).allowed, true);
  }
  const blocked = checkSignupGuardRateLimit({ ip: rateIp, maxRequests: 3 });
  assert.equal(blocked.allowed, false);
  assert.ok(blocked.retryAfterSeconds >= 1);
});
