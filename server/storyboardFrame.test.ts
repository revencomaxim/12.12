import assert from 'node:assert/strict';
import http from 'node:http';
import test from 'node:test';
import express from 'express';
import { IMAGE_PRICING_USD } from './costTelemetry.ts';
import { createCreditMeterMiddleware } from './creditMeterMiddleware.ts';
import { InMemoryCreditStore, resetRefundAbuseGuardForTests } from './creditsService.ts';
import { TOOL_CREDIT_WEIGHTS } from './planCatalog.ts';
import {
  buildStoryboardFramePrompt,
  createStoryboardFrameRouter,
  STORYBOARD_FRAME_FAST_MODEL,
  validateStoryboardFrameRequest,
} from './storyboardFrameService.ts';
import { setSupabaseTokenVerifierForTests } from '../src/lib/supabaseAdmin.ts';

const FREE_JWT = 'hdr.d2_free_user.sig';
const LOW_BALANCE_JWT = 'hdr.d2_low_balance_user.sig';
const MIXED_BUCKET_JWT = 'hdr.d2_mixed_bucket_user.sig';

function setupJwtMock() {
  setSupabaseTokenVerifierForTests(async (token) => {
    if (token === FREE_JWT) {
      return {
        uid: 'user_d2_free',
        id: 'user_d2_free',
        email: 'free@youtumax.com',
        email_verified: true,
        is_anonymous: false,
      };
    }
    if (token === LOW_BALANCE_JWT) {
      return {
        uid: 'user_d2_low',
        id: 'user_d2_low',
        email: 'low@youtumax.com',
        email_verified: true,
        is_anonymous: false,
      };
    }
    if (token === MIXED_BUCKET_JWT) {
      return {
        uid: 'user_d2_mixed',
        id: 'user_d2_mixed',
        email: 'mixed@youtumax.com',
        email_verified: true,
        is_anonymous: false,
      };
    }
    return null;
  });
}

async function startServer(app: express.Express): Promise<{
  baseUrl: string;
  close: () => Promise<void>;
}> {
  return new Promise((resolve) => {
    const server = http.createServer(app);
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      const port = typeof addr === 'object' && addr ? addr.port : 0;
      resolve({
        baseUrl: `http://127.0.0.1:${port}`,
        close: () => new Promise((res) => server.close(() => res())),
      });
    });
  });
}

// Tiny valid 1x1 PNG buffer (67 bytes > 32 minimum)
const SAMPLE_PNG_BUFFER = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64'
);

test('buildStoryboardFramePrompt enforces 9:16 vertical framing, zero-text/watermark hygiene, Creator DNA, and sketch mode', () => {
  const validated = validateStoryboardFrameRequest({
    section: 'Shot 01 — Opening Establishing',
    cameraAndFraming: 'Wide low-angle 24mm gimbal push-in',
    actionAndLighting: 'Barista pours espresso under warm morning window shaft',
    studioFramingAndLighting: 'Natural key light · 35mm · warm shadows',
    creatorVisualStyle: 'Grounded documentary handheld · Kodak warm tones',
    cameraGear: 'Sony FX3 · 24mm f/1.4 GM',
    stylePreset: 'photoreal_frame',
    aspectRatio: '9:16',
  });
  assert.equal(validated.ok, true);
  if (!validated.ok) return;

  const prompt = buildStoryboardFramePrompt(validated.input);
  assert.ok(prompt.includes('vertical 9:16'));
  assert.ok(prompt.includes('Wide low-angle 24mm gimbal push-in'));
  assert.ok(prompt.includes('Barista pours espresso'));
  assert.ok(prompt.includes('Grounded documentary handheld'));
  assert.ok(prompt.includes('Sony FX3'));
  assert.ok(prompt.includes('ZERO embedded text'));
  assert.ok(prompt.includes('ZERO watermarks'));
  assert.ok(prompt.includes('ZERO split-frame borders'));

  const sketchValidated = validateStoryboardFrameRequest({
    cameraAndFraming: 'Overhead macro 50mm',
    formatId: 'split_screen_comparison',
    stylePreset: 'director_sketch',
  });
  assert.equal(sketchValidated.ok, true);
  if (!sketchValidated.ok) return;
  const sketchPrompt = buildStoryboardFramePrompt(sketchValidated.input);
  assert.ok(sketchPrompt.includes('monochrome graphite & ink cinematic storyboard'));
  assert.ok(sketchPrompt.includes('ZERO embedded text'));
  assert.ok(sketchPrompt.includes('split-screen visual comparison framing is allowed'));
});

test('POST /api/scripts/storyboard-frame returns HTTP 400 at $0 API cost on empty visual fields without reserving credits', async () => {
  setupJwtMock();
  resetRefundAbuseGuardForTests();
  const store = new InMemoryCreditStore();
  let generatorCalled = 0;

  const app = express();
  app.use(express.json());
  app.use('/api', createCreditMeterMiddleware({ store }));
  app.use(
    '/api/scripts',
    createStoryboardFrameRouter({
      creditStore: store,
      generateImageImpl: async () => {
        generatorCalled += 1;
        return { buffer: SAMPLE_PNG_BUFFER, mimeType: 'image/png' };
      },
    })
  );

  const { baseUrl, close } = await startServer(app);
  try {
    const res = await fetch(`${baseUrl}/api/scripts/storyboard-frame`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${FREE_JWT}`,
      },
      body: JSON.stringify({
        scriptId: 'proj-1',
        beatId: 'beat-1',
        section: 'Shot 01',
        cameraAndFraming: '   ',
        actionAndLighting: '',
        visualCue: '',
      }),
    });

    assert.equal(res.status, 400);
    const data = (await res.json()) as Record<string, unknown>;
    assert.equal(data.code, 'INVALID_STORYBOARD_FRAME_INPUT');
    assert.equal(generatorCalled, 0);

    // Free wallet untouched (still full 30 starter credits, 0 ledger rows)
    const wallet = await store.getOrCreateWallet({ userId: 'user_d2_free' });
    assert.equal(wallet.totalCredits, 30);
    assert.equal((await store.listRecentLedgerEvents('user_d2_free', 10)).length, 0);
  } finally {
    await close();
  }
});

test('POST /api/scripts/storyboard-frame charges storyboard_frame (5 cr) once, uploads to R2, sets credit headers, and logs USD telemetry', async () => {
  setupJwtMock();
  resetRefundAbuseGuardForTests();
  const store = new InMemoryCreditStore();
  let uploadedKey = '';
  let seenPrompt = '';
  let seenModel = '';

  const app = express();
  app.use(express.json());
  // Mount global middleware BEFORE route to verify ZERO double-charging!
  app.use('/api', createCreditMeterMiddleware({ store }));
  app.use(
    '/api/scripts',
    createStoryboardFrameRouter({
      creditStore: store,
      isR2ConfiguredImpl: () => true,
      generateImageImpl: async ({ prompt, model }) => {
        seenPrompt = prompt;
        seenModel = model;
        return { buffer: SAMPLE_PNG_BUFFER, mimeType: 'image/png', modelUsed: model };
      },
      uploadToR2Impl: async ({ r2Key }) => {
        uploadedKey = r2Key;
        return {
          ok: true,
          r2Key,
          imageUrl: `https://r2.youtumax.test/${r2Key}`,
        };
      },
    })
  );

  const { baseUrl, close } = await startServer(app);
  try {
    assert.equal(TOOL_CREDIT_WEIGHTS.storyboard_frame, 5);
    assert.equal(TOOL_CREDIT_WEIGHTS.storyboard_frame, TOOL_CREDIT_WEIGHTS.visual_image_1k);

    const cfgRes = await fetch(`${baseUrl}/api/scripts/storyboard-frame/config`);
    assert.equal(cfgRes.status, 200);
    const cfgData = (await cfgRes.json()) as Record<string, unknown>;
    assert.equal(cfgData.ok, true);
    assert.equal(cfgData.actionKey, 'storyboard_frame');
    assert.equal(cfgData.creditCost, TOOL_CREDIT_WEIGHTS.storyboard_frame);
    assert.equal(cfgData.model, STORYBOARD_FRAME_FAST_MODEL);

    const res = await fetch(`${baseUrl}/api/scripts/storyboard-frame`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${FREE_JWT}`,
      },
      body: JSON.stringify({
        scriptId: 'proj-cinematic-1',
        beatId: 's1',
        section: 'Shot 01 — Establishing Hook',
        cameraAndFraming: 'Wide low-angle establishing frame · 24mm gimbal push-in',
        actionAndLighting: 'Warm window key light across desk',
        creatorVisualStyle: 'Moody documentary minimalism',
        aspectRatio: '9:16',
        stylePreset: 'photoreal_frame',
      }),
    });

    assert.equal(res.status, 200);
    assert.equal(res.headers.get('X-Credits-Deducted'), '5');
    assert.equal(res.headers.get('X-Credits-Remaining'), '25');
    assert.equal(res.headers.get('X-Credits-Refunded'), null);

    const data = (await res.json()) as Record<string, unknown>;
    assert.equal(data.ok, true);
    assert.equal(data.creditsCharged, 5);
    assert.equal(data.aspectRatio, '9:16');
    assert.equal(data.stylePreset, 'photoreal_frame');
    assert.equal(seenModel, STORYBOARD_FRAME_FAST_MODEL);
    assert.ok(seenPrompt.includes('vertical 9:16'));
    assert.ok(seenPrompt.includes('ZERO embedded text'));
    assert.ok(uploadedKey.startsWith('storyboard-frames/user_d2_free/proj-cinematic-1/'));
    assert.equal(data.imageUrl, `https://r2.youtumax.test/${uploadedKey}`);

    // Verify exact wallet deduction & settled ledger telemetry ($0.045 standard 1K image)
    const wallet = await store.getOrCreateWallet({ userId: 'user_d2_free' });
    assert.equal(wallet.totalCredits, 25);
    const ledger = await store.listRecentLedgerEvents('user_d2_free', 10);
    assert.equal(ledger.length, 1);
    assert.equal(ledger[0].actionKey, 'storyboard_frame');
    assert.equal(ledger[0].status, 'settled');
    assert.equal(ledger[0].creditsDelta, -5);
    assert.equal(ledger[0].estimatedUsdCost, IMAGE_PRICING_USD.standard1k);
  } finally {
    await close();
  }
});

test('POST /api/scripts/storyboard-frame enforces Zero-Data-on-Refund and restores exact monthly + top-up buckets on image or R2 failure', async () => {
  setupJwtMock();
  resetRefundAbuseGuardForTests();
  const store = new InMemoryCreditStore();
  // Seed user with 2 monthly + 30 starter top-up = 32 total -> a 5 cr reserve takes 2 monthly + 3 top-up
  await store.applySubscriptionState({
    userId: 'user_d2_mixed',
    planTier: 'starter',
    billingInterval: 'monthly',
    subscriptionStatus: 'active',
    monthlyCreditCap: 250,
    resetMonthlyCredits: true,
  });
  await store.reserveCredits({
    userId: 'user_d2_mixed',
    actionKey: 'script_generate',
    requiredCredits: 248,
  });
  const seeded = await store.getOrCreateWallet({ userId: 'user_d2_mixed' });
  assert.equal(seeded.monthlyCredits, 2);
  assert.equal(seeded.topupCredits, 30);
  assert.equal(seeded.totalCredits, 32);

  // Case A: Image generator throws
  const appGenFail = express();
  appGenFail.use(express.json());
  appGenFail.use('/api', createCreditMeterMiddleware({ store }));
  appGenFail.use(
    '/api/scripts',
    createStoryboardFrameRouter({
      creditStore: store,
      generateImageImpl: async () => {
        throw new Error('Upstream Vertex image backend 503');
      },
    })
  );

  const serverA = await startServer(appGenFail);
  try {
    const res = await fetch(`${serverA.baseUrl}/api/scripts/storyboard-frame`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${MIXED_BUCKET_JWT}`,
      },
      body: JSON.stringify({
        scriptId: 'proj-2',
        beatId: 's1',
        cameraAndFraming: 'Close-up 50mm hand pour',
      }),
    });

    assert.equal(res.status, 502);
    assert.equal(res.headers.get('X-Credits-Refunded'), 'true');
    assert.equal(res.headers.get('X-Credits-Remaining'), '32');

    const data = (await res.json()) as Record<string, unknown>;
    assert.equal(data.ok, false);
    assert.equal(data.imageUrl, undefined);
    assert.equal(data.refunded, true);
    assert.equal(data.refundNotice, 'No credits were charged.');

    const wallet = await store.getOrCreateWallet({ userId: 'user_d2_mixed' });
    assert.equal(wallet.monthlyCredits, 2);
    assert.equal(wallet.topupCredits, 30);
    assert.equal(wallet.totalCredits, 32);
  } finally {
    await serverA.close();
  }

  // Case B: R2 upload fails -> must throw inside withCredits & refund without returning base64
  const appR2Fail = express();
  appR2Fail.use(express.json());
  appR2Fail.use('/api', createCreditMeterMiddleware({ store }));
  appR2Fail.use(
    '/api/scripts',
    createStoryboardFrameRouter({
      creditStore: store,
      isR2ConfiguredImpl: () => true,
      generateImageImpl: async () => ({
        buffer: SAMPLE_PNG_BUFFER,
        mimeType: 'image/png',
      }),
      uploadToR2Impl: async () => ({
        ok: false,
        error: 'R2 PutObject timeout',
      }),
    })
  );

  const serverB = await startServer(appR2Fail);
  try {
    const res = await fetch(`${serverB.baseUrl}/api/scripts/storyboard-frame`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${MIXED_BUCKET_JWT}`,
      },
      body: JSON.stringify({
        scriptId: 'proj-2',
        beatId: 's2',
        cameraAndFraming: 'Wide street establishing shot',
      }),
    });

    assert.equal(res.status, 502);
    assert.equal(res.headers.get('X-Credits-Refunded'), 'true');
    assert.equal(res.headers.get('X-Credits-Remaining'), '32');

    const data = (await res.json()) as Record<string, unknown>;
    assert.equal(data.ok, false);
    assert.equal(data.imageUrl, undefined);
    assert.equal(data.refunded, true);

    const wallet = await store.getOrCreateWallet({ userId: 'user_d2_mixed' });
    assert.equal(wallet.monthlyCredits, 2);
    assert.equal(wallet.topupCredits, 30);
    assert.equal(wallet.totalCredits, 32);
  } finally {
    await serverB.close();
  }
});

test('POST /api/scripts/storyboard-frame returns HTTP 402 INSUFFICIENT_CREDITS when wallet has fewer than 5 credits', async () => {
  setupJwtMock();
  resetRefundAbuseGuardForTests();
  const store = new InMemoryCreditStore();
  // Drain 27 of 30 starter credits so only 3 remain
  await store.getOrCreateWallet({ userId: 'user_d2_low' });
  await store.reserveCredits({
    userId: 'user_d2_low',
    actionKey: 'script_generate',
    requiredCredits: 27,
  });

  let generatorCalled = 0;
  const app = express();
  app.use(express.json());
  app.use('/api', createCreditMeterMiddleware({ store }));
  app.use(
    '/api/scripts',
    createStoryboardFrameRouter({
      creditStore: store,
      generateImageImpl: async () => {
        generatorCalled += 1;
        return { buffer: SAMPLE_PNG_BUFFER, mimeType: 'image/png' };
      },
    })
  );

  const { baseUrl, close } = await startServer(app);
  try {
    const res = await fetch(`${baseUrl}/api/scripts/storyboard-frame`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${LOW_BALANCE_JWT}`,
      },
      body: JSON.stringify({
        scriptId: 'proj-low',
        beatId: 's1',
        cameraAndFraming: 'Medium shot · handheld drift',
      }),
    });

    assert.equal(res.status, 402);
    const data = (await res.json()) as Record<string, unknown>;
    assert.equal(data.code, 'INSUFFICIENT_CREDITS');
    assert.equal(data.actionKey, 'storyboard_frame');
    assert.equal(data.requiredCredits, 5);
    assert.equal(data.remainingCredits, 3);
    assert.equal(generatorCalled, 0);
  } finally {
    await close();
  }
});
