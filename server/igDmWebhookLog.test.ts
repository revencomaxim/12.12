import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import http from 'node:http';
import express from 'express';
import {
  MAX_IG_DM_WEBHOOK_RECEIPTS,
  clearWebhookReceiptsForTests,
  extractFourDigitPairingCode,
  listWebhookReceipts,
  maskSenderId,
  recordWebhookReceipt,
} from './igDmWebhookLog.ts';
import {
  createInstagramPairingCode,
  getInstagramUserLinkByUserId,
  resetInstagramBotStoreForTests,
} from '../src/db/index.ts';
import {
  createInstagramBotRouter,
  type RawBodyRequest,
} from '../src/routes/instagramBotRoutes.ts';
import { setSupabaseTokenVerifierForTests } from '../src/lib/supabaseAdmin.ts';

function signSha256(rawJson: string, secret: string): string {
  return `sha256=${crypto.createHmac('sha256', secret).update(Buffer.from(rawJson, 'utf8')).digest('hex')}`;
}

async function withWebhookTestServer(
  fn: (baseUrl: string) => Promise<void>,
  options?: { awaitWebhookProcessing?: boolean; fetchImpl?: typeof fetch }
): Promise<void> {
  const app = express();
  app.use(
    express.json({
      limit: '4mb',
      verify: (req, _res, buf) => {
        const rawReq = req as RawBodyRequest;
        if ((rawReq.originalUrl || rawReq.url || '').startsWith('/api/webhooks/instagram')) {
          rawReq.rawBody = Buffer.from(buf);
        }
      },
    })
  );
  app.use(
    createInstagramBotRouter({
      awaitWebhookProcessing: options?.awaitWebhookProcessing ?? false,
      fetchImpl:
        options?.fetchImpl ??
        (async () =>
          new Response(JSON.stringify({ recipient_id: 'igsid_test', message_id: 'm_out' }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          })) as unknown as typeof fetch,
      invokeModelFn: async () => ({
        text: JSON.stringify({
          visualBreakdown: {
            formatDetected: 'cinematic_visual',
            hookMechanic: 'Fast match cut.',
            pacingNotes: '1.2s opening cut.',
            lightingAndFraming: 'Side key.',
            whyItWorked: 'Clear visual tension.',
          },
          tailoredConcepts: [],
        }),
      }),
    })
  );

  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address() as { port: number };
  const baseUrl = `http://127.0.0.1:${addr.port}`;
  try {
    await fn(baseUrl);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}

test('igDmWebhookLog ring buffer caps at 20 receipts, masks sender IDs, redacts secrets, and extracts flexible 4-digit codes', () => {
  clearWebhookReceiptsForTests();

  assert.equal(maskSenderId('17841475114186248'), '••••6248');
  assert.equal(maskSenderId('1234'), '••••');
  assert.equal(maskSenderId(''), null);

  assert.deepEqual(extractFourDigitPairingCode('4821'), {
    code: '4821',
    isDirectCodeMessage: true,
    allCandidates: ['4821'],
  });
  assert.deepEqual(extractFourDigitPairingCode('  code: 4821  '), {
    code: '4821',
    isDirectCodeMessage: true,
    allCandidates: ['4821'],
  });
  assert.deepEqual(extractFourDigitPairingCode('CODE-9012'), {
    code: '9012',
    isDirectCodeMessage: true,
    allCandidates: ['9012'],
  });
  assert.deepEqual(extractFourDigitPairingCode('hey my code is 7731 thanks'), {
    code: '7731',
    isDirectCodeMessage: false,
    allCandidates: ['7731'],
  });

  for (let i = 0; i < 25; i += 1) {
    recordWebhookReceipt({
      method: 'POST',
      signatureStatus: 'valid',
      object: 'instagram',
      eventCount: 1,
      senderId: `99990000${String(i).padStart(4, '0')}`,
      actionOutcome: 'NO_ACTIONABLE_EVENT',
      detail: `Bearer EAA1234567890abcdef123456 detail ${i}`,
    });
  }

  const list = listWebhookReceipts();
  assert.equal(list.length, MAX_IG_DM_WEBHOOK_RECEIPTS);
  assert.equal(list[0].senderIdMasked, '••••0024');
  assert.equal(list[0].detail?.includes('EAA1234567890'), false);
  assert.ok(list[0].detail?.includes('[REDACTED]'));
});

test('Webhook supports META_APP_SECRET & IG_WEBHOOK_VERIFY_TOKEN aliases, object="page", self-echo guard, flexible pairing, and admin diagnostics gate', async () => {
  resetInstagramBotStoreForTests();

  const savedEnv = {
    INSTAGRAM_APP_SECRET: process.env.INSTAGRAM_APP_SECRET,
    META_APP_SECRET: process.env.META_APP_SECRET,
    INSTAGRAM_WEBHOOK_VERIFY_TOKEN: process.env.INSTAGRAM_WEBHOOK_VERIFY_TOKEN,
    IG_WEBHOOK_VERIFY_TOKEN: process.env.IG_WEBHOOK_VERIFY_TOKEN,
  };

  delete process.env.INSTAGRAM_APP_SECRET;
  delete process.env.INSTAGRAM_WEBHOOK_VERIFY_TOKEN;
  process.env.META_APP_SECRET = 'meta_alias_secret_2026';
  process.env.IG_WEBHOOK_VERIFY_TOKEN = 'ig_alias_verify_token_2026';

  setSupabaseTokenVerifierForTests(async (token) => {
    if (token === 'admin_tok') {
      return {
        uid: 'admin-user-1',
        id: 'admin-user-1',
        email: 'maximrevencode@gmail.com',
        email_verified: true,
        is_anonymous: false,
      };
    }
    if (token === 'member_tok') {
      return {
        uid: 'member-user-1',
        id: 'member-user-1',
        email: 'creator@example.com',
        email_verified: true,
        is_anonymous: false,
      };
    }
    return null;
  });

  try {
    const codeRecord = await createInstagramPairingCode('member-user-1');

    // Intentionally fail outbound Graph API to prove pairing STILL commits and returns 200 OK
    const failingReplyFetch = (async () =>
      new Response(JSON.stringify({ error: { message: 'token expired' } }), {
        status: 400,
        headers: { 'Content-Type': 'application/json' },
      })) as unknown as typeof fetch;

    await withWebhookTestServer(
      async (baseUrl) => {
        // 1. GET challenge verification with IG_WEBHOOK_VERIFY_TOKEN alias
        const getRes = await fetch(
          `${baseUrl}/api/webhooks/instagram?hub.mode=subscribe&hub.verify_token=ig_alias_verify_token_2026&hub.challenge=chal_999`
        );
        assert.equal(getRes.status, 200);
        assert.equal(await getRes.text(), 'chal_999');

        // 2. POST with object="page" and "code: XXXX" using META_APP_SECRET alias
        const pairPayload = JSON.stringify({
          object: 'page',
          entry: [
            {
              id: '17841475114186248',
              time: Date.now(),
              messaging: [
                {
                  sender: { id: 'igsid_sender_8844' },
                  recipient: { id: '17841475114186248' },
                  timestamp: Date.now(),
                  message: {
                    mid: 'mid_pair_page_1',
                    text: `code: ${codeRecord.code}`,
                  },
                },
                {
                  // Self-echo without is_echo flag (sender === recipient)
                  sender: { id: '17841475114186248' },
                  recipient: { id: '17841475114186248' },
                  timestamp: Date.now(),
                  message: {
                    mid: 'mid_self_echo_1',
                    text: 'Connected to YouTuMax.',
                  },
                },
              ],
            },
          ],
        });

        const pairRes = await fetch(`${baseUrl}/api/webhooks/instagram`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Hub-Signature-256': signSha256(pairPayload, 'meta_alias_secret_2026'),
          },
          body: pairPayload,
        });
        assert.equal(pairRes.status, 200);
        const pairBody = (await pairRes.json()) as {
          received: boolean;
          actions: Array<{ kind: string; pairingSuccess?: boolean; reason?: string }>;
        };
        assert.equal(pairBody.received, true);
        assert.equal(pairBody.actions[0].kind, 'pairing');
        assert.equal(pairBody.actions[0].pairingSuccess, true);
        assert.equal(pairBody.actions[1].kind, 'ignored');
        assert.equal(pairBody.actions[1].reason, 'is_echo');

        // Confirm DB link persisted even though outbound DM reply failed
        const link = await getInstagramUserLinkByUserId('member-user-1');
        assert.ok(link);
        assert.equal(link?.igsid, 'igsid_sender_8844');

        // 3. POST shared Reel via instagram.com/share/ URL
        const reelPayload = JSON.stringify({
          object: 'instagram',
          entry: [
            {
              id: '17841475114186248',
              messaging: [
                {
                  sender: { id: 'igsid_sender_8844' },
                  recipient: { id: '17841475114186248' },
                  message: {
                    mid: 'mid_share_reel_1',
                    text: 'https://www.instagram.com/share/reel/BA99887766/',
                  },
                },
              ],
            },
          ],
        });
        const reelRes = await fetch(`${baseUrl}/api/webhooks/instagram`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Hub-Signature-256': signSha256(reelPayload, 'meta_alias_secret_2026'),
          },
          body: reelPayload,
        });
        assert.equal(reelRes.status, 200);
        const reelBody = (await reelRes.json()) as {
          actions: Array<{ kind: string }>;
        };
        assert.equal(reelBody.actions[0].kind, 'queued_media');

        // 4. Non-admin CANNOT access /api/instagram/dm/webhook-diagnostics
        const unauthDiag = await fetch(`${baseUrl}/api/instagram/dm/webhook-diagnostics`);
        assert.equal(unauthDiag.status, 401);

        const memberDiag = await fetch(`${baseUrl}/api/instagram/dm/webhook-diagnostics`, {
          headers: { Authorization: 'Bearer member_tok' },
        });
        assert.equal(memberDiag.status, 403);

        // 5. Verified admin receives diagnostics payload with receipts and zero raw secrets
        const adminDiag = await fetch(`${baseUrl}/api/instagram/dm/webhook-diagnostics`, {
          headers: { Authorization: 'Bearer admin_tok' },
        });
        assert.equal(adminDiag.status, 200);
        const diagRawText = await adminDiag.text();
        assert.equal(diagRawText.includes('meta_alias_secret_2026'), false);
        assert.equal(diagRawText.includes('ig_alias_verify_token_2026'), false);

        const diagJson = JSON.parse(diagRawText) as {
          callbackUrl: string;
          webhookPath: string;
          config: { hasVerifyToken: boolean; hasAppSecret: boolean; webhookPath: string };
          receipts: Array<{ actionOutcome: string; method: string; object: string | null }>;
        };
        assert.equal(diagJson.callbackUrl, 'https://revencofilms.ai.studio/api/webhooks/instagram');
        assert.equal(diagJson.webhookPath, '/api/webhooks/instagram');
        assert.equal(diagJson.config.hasVerifyToken, true);
        assert.equal(diagJson.config.hasAppSecret, true);
        const outcomes = diagJson.receipts.map((r) => r.actionOutcome);
        assert.ok(outcomes.includes('VERIFIED_CHALLENGE'));
        assert.ok(outcomes.includes('PAIRED_SUCCESS'));
        assert.ok(outcomes.includes('IGNORED_ECHO'));
        assert.ok(outcomes.includes('REEL_INGESTED'));
      },
      { awaitWebhookProcessing: false, fetchImpl: failingReplyFetch }
    );
  } finally {
    setSupabaseTokenVerifierForTests(null);
    if (savedEnv.INSTAGRAM_APP_SECRET === undefined) delete process.env.INSTAGRAM_APP_SECRET;
    else process.env.INSTAGRAM_APP_SECRET = savedEnv.INSTAGRAM_APP_SECRET;
    if (savedEnv.META_APP_SECRET === undefined) delete process.env.META_APP_SECRET;
    else process.env.META_APP_SECRET = savedEnv.META_APP_SECRET;
    if (savedEnv.INSTAGRAM_WEBHOOK_VERIFY_TOKEN === undefined)
      delete process.env.INSTAGRAM_WEBHOOK_VERIFY_TOKEN;
    else process.env.INSTAGRAM_WEBHOOK_VERIFY_TOKEN = savedEnv.INSTAGRAM_WEBHOOK_VERIFY_TOKEN;
    if (savedEnv.IG_WEBHOOK_VERIFY_TOKEN === undefined) delete process.env.IG_WEBHOOK_VERIFY_TOKEN;
    else process.env.IG_WEBHOOK_VERIFY_TOKEN = savedEnv.IG_WEBHOOK_VERIFY_TOKEN;
  }
});

test('aiorevenco@gmail.com admin gate, multi-secret matchedSecretEnv, Meta v27.0 numeric sender IDs, masked secret tails, and Doppler sync-env allowlist', async () => {
  resetInstagramBotStoreForTests();

  const savedEnv = {
    INSTAGRAM_APP_SECRET: process.env.INSTAGRAM_APP_SECRET,
    META_APP_SECRET: process.env.META_APP_SECRET,
    FACEBOOK_APP_SECRET: process.env.FACEBOOK_APP_SECRET,
    INSTAGRAM_WEBHOOK_VERIFY_TOKEN: process.env.INSTAGRAM_WEBHOOK_VERIFY_TOKEN,
    IG_WEBHOOK_VERIFY_TOKEN: process.env.IG_WEBHOOK_VERIFY_TOKEN,
    DOPPLER_TOKEN: process.env.DOPPLER_TOKEN,
    GEMINI_API_KEY: process.env.GEMINI_API_KEY,
    ADMIN_EMAILS: process.env.ADMIN_EMAILS,
  };

  delete process.env.ADMIN_EMAILS;
  delete process.env.FACEBOOK_APP_SECRET;
  process.env.INSTAGRAM_APP_SECRET = 'test_ig_secret_tail_1111';
  process.env.META_APP_SECRET = 'test_meta_secret_tail_2222';
  process.env.INSTAGRAM_WEBHOOK_VERIFY_TOKEN = 'test_verify_tail_3333';
  process.env.DOPPLER_TOKEN = 'dp.st.test_token_0000';
  process.env.GEMINI_API_KEY = 'sentinel_gemini_key_untouched';

  setSupabaseTokenVerifierForTests(async (token) => {
    if (token === 'aio_admin_tok') {
      return {
        uid: 'aio-admin-uid',
        id: 'aio-admin-uid',
        email: 'aiorevenco@gmail.com',
        email_verified: true,
        is_anonymous: false,
      };
    }
    return null;
  });

  try {
    const codeRecord = await createInstagramPairingCode('aio-admin-uid');

    const mockFetch = (async (input: string | URL) => {
      const url = String(input);
      if (url.includes('api.doppler.com/v3/configs/config/secrets/download')) {
        return new Response(
          JSON.stringify({
            INSTAGRAM_APP_SECRET: 'test_ig_secret_tail_8060',
            META_APP_SECRET: 'test_meta_secret_tail_9090',
            GEMINI_API_KEY: 'SHOULD_NEVER_OVERWRITE_GEMINI_KEY',
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      return new Response(JSON.stringify({ recipient_id: '23245', message_id: 'm_out_2' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }) as unknown as typeof fetch;

    await withWebhookTestServer(
      async (baseUrl) => {
        // 1. Meta v27.0 entry[].changes[] payload with numeric sender.id signed with META_APP_SECRET
        const v27ChangesPayload = JSON.stringify({
          object: 'instagram',
          entry: [
            {
              id: '0',
              time: 1775600000,
              changes: [
                {
                  field: 'messages',
                  value: {
                    sender: { id: 12334455 },
                    recipient: { id: 23245 },
                    timestamp: '1775600000',
                    message: {
                      mid: 'mid_v27_numeric_1',
                      text: codeRecord.code,
                    },
                  },
                },
              ],
            },
          ],
        });

        const v27Res = await fetch(`${baseUrl}/api/webhooks/instagram`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Hub-Signature-256': signSha256(v27ChangesPayload, 'test_meta_secret_tail_2222'),
          },
          body: v27ChangesPayload,
        });
        assert.equal(v27Res.status, 200);

        // 2. Signed with wrong secret -> 401 + SIGNATURE_MISMATCH recorded
        const badSigRes = await fetch(`${baseUrl}/api/webhooks/instagram`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Hub-Signature-256': signSha256(v27ChangesPayload, 'wrong_secret_xyz'),
          },
          body: v27ChangesPayload,
        });
        assert.equal(badSigRes.status, 401);

        // 3. aiorevenco@gmail.com passes requireVerifiedAdmin on GET /api/instagram/dm/webhook-diagnostics
        const diagRes = await fetch(`${baseUrl}/api/instagram/dm/webhook-diagnostics`, {
          headers: { Authorization: 'Bearer aio_admin_tok' },
        });
        assert.equal(diagRes.status, 200);
        const rawText = await diagRes.text();

        // ZERO raw secrets leaked
        assert.equal(rawText.includes('test_ig_secret_tail_1111'), false);
        assert.equal(rawText.includes('test_meta_secret_tail_2222'), false);
        assert.equal(rawText.includes('test_verify_tail_3333'), false);

        const diag = JSON.parse(rawText) as {
          webhookUrl: string;
          secrets: Array<{ envName: string; configured: boolean; maskedTail: string | null }>;
          pairingStoreMode: string;
          supabaseTableCheck: { tables: Array<{ name: string; exists: boolean }> };
          recentReceipts: Array<{
            actionOutcome: string;
            matchedSecretEnv: string | null;
            senderIdMasked: string | null;
          }>;
        };
        assert.equal(diag.webhookUrl, 'https://revencofilms.ai.studio/api/webhooks/instagram');
        assert.ok(['supabase_service_role', 'cloud_sql', 'ram_fallback'].includes(diag.pairingStoreMode));
        assert.equal(diag.supabaseTableCheck.tables.length, 6);
        assert.ok(
          diag.supabaseTableCheck.tables.some((t) => t.name === 'instagram_webhook_logs')
        );

        const igSecretSummary = diag.secrets.find((s) => s.envName === 'INSTAGRAM_APP_SECRET');
        const metaSecretSummary = diag.secrets.find((s) => s.envName === 'META_APP_SECRET');
        assert.equal(igSecretSummary?.maskedTail, '****1111');
        assert.equal(metaSecretSummary?.maskedTail, '****2222');

        const pairedReceipt = diag.recentReceipts.find((r) => r.actionOutcome === 'PAIRED_SUCCESS');
        assert.ok(pairedReceipt);
        assert.equal(pairedReceipt?.matchedSecretEnv, 'META_APP_SECRET');
        assert.equal(pairedReceipt?.senderIdMasked, '••••4455');

        const failedReceipt = diag.recentReceipts.find((r) => r.actionOutcome === 'SIGNATURE_FAILED');
        assert.ok(failedReceipt);
        assert.equal(failedReceipt?.matchedSecretEnv, 'SIGNATURE_MISMATCH');

        // 4. POST /api/instagram/dm/sync-env updates ONLY allowlisted Meta keys and leaves GEMINI_API_KEY untouched
        const syncRes = await fetch(`${baseUrl}/api/instagram/dm/sync-env`, {
          method: 'POST',
          headers: { Authorization: 'Bearer aio_admin_tok' },
        });
        assert.equal(syncRes.status, 200);
        const syncRaw = await syncRes.text();
        assert.equal(syncRaw.includes('test_ig_secret_tail_8060'), false);
        assert.equal(syncRaw.includes('test_meta_secret_tail_9090'), false);
        const syncJson = JSON.parse(syncRaw) as {
          ok: boolean;
          updatedKeys: string[];
          secrets: Array<{ envName: string; maskedTail: string | null }>;
        };
        assert.equal(syncJson.ok, true);
        assert.ok(syncJson.updatedKeys.includes('INSTAGRAM_APP_SECRET'));
        assert.ok(syncJson.updatedKeys.includes('META_APP_SECRET'));
        assert.equal(syncJson.updatedKeys.includes('GEMINI_API_KEY'), false);
        assert.equal(process.env.GEMINI_API_KEY, 'sentinel_gemini_key_untouched');
        assert.equal(
          syncJson.secrets.find((s) => s.envName === 'INSTAGRAM_APP_SECRET')?.maskedTail,
          '****8060'
        );
      },
      { awaitWebhookProcessing: false, fetchImpl: mockFetch }
    );
  } finally {
    setSupabaseTokenVerifierForTests(null);
    for (const [k, v] of Object.entries(savedEnv)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  }
});

test('extractFourDigitPairingCode handles zero-width characters, full-width digits, prefixes, and trailing punctuation', () => {
  assert.deepEqual(extractFourDigitPairingCode('\u200B4821\uFEFF'), {
    code: '4821',
    isDirectCodeMessage: true,
    allCandidates: ['4821'],
  });
  assert.deepEqual(extractFourDigitPairingCode('#4821'), {
    code: '4821',
    isDirectCodeMessage: true,
    allCandidates: ['4821'],
  });
  assert.deepEqual(extractFourDigitPairingCode('code=4821'), {
    code: '4821',
    isDirectCodeMessage: true,
    allCandidates: ['4821'],
  });
  assert.deepEqual(extractFourDigitPairingCode('link 4821!'), {
    code: '4821',
    isDirectCodeMessage: true,
    allCandidates: ['4821'],
  });
  assert.deepEqual(extractFourDigitPairingCode('４８２１.'), {
    code: '4821',
    isDirectCodeMessage: true,
    allCandidates: ['4821'],
  });
});

