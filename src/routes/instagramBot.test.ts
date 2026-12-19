import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import http from 'node:http';
import express from 'express';
import {
  DEFAULT_INSTAGRAM_BOT_HANDLE,
  DEFAULT_INSTAGRAM_DM_DAILY_QUOTA,
  DEFAULT_INSTAGRAM_IG_ACCOUNT_ID,
  DEFAULT_INSTAGRAM_LOGIN_CONFIG_ID,
  DEFAULT_INSTAGRAM_WEBHOOK_VERIFY_TOKEN,
  createInstagramDmInboxItem,
  createInstagramPairingCode,
  getInstagramBotConfig,
  getInstagramDmDailyQuotaLimit,
  getInstagramUserLinkByUserId,
  getMaskedInstagramBotConfig,
  listInstagramDmInboxItems,
  listInstagramWebhookLogs,
  maskSecretToken,
  resetInstagramBotStoreForTests,
  resolveInstagramGraphApiTarget,
  resolveOptionalInfraEnv,
  saveInstagramBotConfig,
} from '../db/index.ts';
import {
  createInstagramBotRouter,
  createMetaSignedRequest,
  extractMessagingEventsFromWebhookEntry,
  handleInstagramMessagingEvent,
  resolveLiveWebhookCallbackUrl,
  verifyAndParseMetaSignedRequest,
  verifyMetaWebhookSignature,
  type RawBodyRequest,
} from './instagramBotRoutes.ts';
import {
  processIncomingInstagramDm,
  sendInstagramBotTextReply,
} from '../services/instagramDmPipeline.ts';
import {
  resetInstagramMediaStorageForTests,
  stageEphemeralDmClip,
  storeDmKeyframeThumbnail,
} from '../services/instagramMediaStorage.ts';
import { sharedGuestTokenStore } from './guestAuthRoutes.ts';

function signWebhookPayload(rawJson: string, appSecret: string): string {
  const digest = crypto.createHmac('sha256', appSecret).update(Buffer.from(rawJson, 'utf8')).digest('hex');
  return `sha256=${digest}`;
}

async function withTestServer(
  fn: (baseUrl: string) => Promise<void>
): Promise<void> {
  const app = express();
  app.use(
    express.json({
      limit: '16mb',
      verify: (req, _res, buf) => {
        const rawReq = req as RawBodyRequest;
        if ((rawReq.originalUrl || rawReq.url || '').startsWith('/api/webhooks/instagram')) {
          rawReq.rawBody = Buffer.from(buf);
        }
      },
    })
  );

  // Mock AI model invocation so tests run deterministically offline in milliseconds
  app.use(
    createInstagramBotRouter({
      awaitWebhookProcessing: true,
      fetchImpl: (async () =>
        new Response(JSON.stringify({ recipient_id: 'igsid_1', message_id: 'm_out_1' }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        })) as unknown as typeof fetch,
      invokeModelFn: async () => ({
        text: JSON.stringify({
          visualBreakdown: {
            formatDetected: 'cinematic_visual',
            hookMechanic: 'Kinetic whip-pan into macro lens lock.',
            pacingNotes: '1.4s fast setup cuts into 3.5s hero reveal.',
            lightingAndFraming: '45-degree key light with deep negative fill.',
            whyItWorked: 'Immediate visual contrast + tactile foley hook.',
          },
          tailoredConcepts: [
            {
              title: 'Silent Gym Macro Progression',
              productionFormat: 'cinematic_visual',
              hook: '[VISUAL PATTERN INTERRUPT] Macro close-up of chalk dust and barbell knurling with crisp metallic foley.',
              angleSummary: 'Adapts the whip-pan contrast lighting to your solo gym B-roll setup.',
              beats: [
                {
                  label: 'Tactile Open',
                  timing: '0:00–0:02',
                  visualDirection: 'Macro 35mm shot of hands gripping bar in side-key shadow.',
                  audioOrDialogue: '[FOLEY] Chalk clap + low sub-bass swell (zero spoken dialogue).',
                  onScreenText: '01 · FRAME',
                },
                {
                  label: 'Motion Sequence',
                  timing: '0:02–0:06',
                  visualDirection: 'Low-angle tracking shot following the lift silhouette.',
                  audioOrDialogue: '[FOLEY + SFX] Heavy plate rattle synced to cut.',
                },
                {
                  label: 'Payoff Frame',
                  timing: '0:06–0:10',
                  visualDirection: 'Wide symmetrical composition holding for 3 seconds.',
                  audioOrDialogue: '[AMBIENCE] Clean room tone tail.',
                },
              ],
            },
            {
              title: 'Voiceover Lighting Breakdown',
              productionFormat: 'voiceover_broll',
              hook: 'One lighting tweak completely changed how my solo gym clips look.',
              angleSummary: 'Explains the 45-degree negative fill technique over your B-roll.',
              beats: [
                {
                  label: 'Hook',
                  timing: '0:00–0:03',
                  visualDirection: 'Split screen before/after lighting comparison.',
                  audioOrDialogue: 'One lighting tweak completely changed how my solo gym clips look.',
                },
                {
                  label: 'Setup',
                  timing: '0:03–0:08',
                  visualDirection: 'Behind-the-scenes angle showing tube light placement.',
                  audioOrDialogue: 'Kill the overhead fluorescent spill and place one key at 45 degrees.',
                },
              ],
            },
            {
              title: '3 Solo Framing Rules',
              productionFormat: 'text_over_broll',
              hook: '3 framing rules for solo gym shoots.',
              angleSummary: 'High-save silent text-over-B-roll checklist.',
              beats: [
                {
                  label: 'Rule 1',
                  timing: '0:00–0:04',
                  visualDirection: 'Silhouette hero shot with clean upper-third headroom.',
                  audioOrDialogue: '[INSTRUMENTAL] Subtle beat drop.',
                  onScreenText: '1. Shoot into the shadow side',
                },
                {
                  label: 'Rule 2',
                  timing: '0:04–0:08',
                  visualDirection: 'Locked-off tripod wide frame.',
                  audioOrDialogue: '[INSTRUMENTAL] Percussive transient.',
                  onScreenText: '2. Lock exposure before stepping in',
                },
              ],
            },
          ],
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

test('GET /api/webhooks/instagram verifies hub.verify_token in constant time (200 on match, 403 on mismatch)', async () => {
  resetInstagramBotStoreForTests();
  await saveInstagramBotConfig(
    {
      botHandle: 'youtumax',
      appSecret: 'test_meta_app_secret_9911',
      webhookVerifyToken: 'my_verify_token_secret_1234',
    },
    'test-admin'
  );

  await withTestServer(async (baseUrl) => {
    const okRes = await fetch(
      `${baseUrl}/api/webhooks/instagram?hub.mode=subscribe&hub.verify_token=my_verify_token_secret_1234&hub.challenge=challenge_accepted_9876`
    );
    assert.equal(okRes.status, 200);
    const challengeBody = await okRes.text();
    assert.equal(challengeBody, 'challenge_accepted_9876');

    const badTokenRes = await fetch(
      `${baseUrl}/api/webhooks/instagram?hub.mode=subscribe&hub.verify_token=wrong_token&hub.challenge=challenge_accepted_9876`
    );
    assert.equal(badTokenRes.status, 403);

    const badModeRes = await fetch(
      `${baseUrl}/api/webhooks/instagram?hub.mode=unsubscribe&hub.verify_token=my_verify_token_secret_1234&hub.challenge=challenge_accepted_9876`
    );
    assert.equal(badModeRes.status, 403);
  });
});

test('POST /api/webhooks/instagram enforces X-Hub-Signature-256 HMAC on rawBody (200 valid, 401 tampered or missing)', async () => {
  resetInstagramBotStoreForTests();
  const appSecret = 'meta_secret_key_for_hmac_verification_2026';
  await saveInstagramBotConfig(
    {
      botHandle: 'youtumax',
      appSecret,
      webhookVerifyToken: 'verify_token_1',
    },
    'test-admin'
  );

  const rawBody = JSON.stringify({
    object: 'instagram',
    entry: [],
  });

  // Direct unit check on verifyMetaWebhookSignature
  const validSig = signWebhookPayload(rawBody, appSecret);
  assert.equal(
    verifyMetaWebhookSignature({
      rawBody: Buffer.from(rawBody, 'utf8'),
      signatureHeader: validSig,
      appSecret,
    }),
    true
  );
  assert.equal(
    verifyMetaWebhookSignature({
      rawBody: Buffer.from(rawBody + ' ', 'utf8'),
      signatureHeader: validSig,
      appSecret,
    }),
    false
  );

  await withTestServer(async (baseUrl) => {
    // 1. Missing signature -> 401
    const missingRes = await fetch(`${baseUrl}/api/webhooks/instagram`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: rawBody,
    });
    assert.equal(missingRes.status, 401);

    // 2. Tampered body with old signature -> 401
    const tamperedBody = JSON.stringify({
      object: 'instagram',
      entry: [{ id: 'tampered' }],
    });
    const tamperedRes = await fetch(`${baseUrl}/api/webhooks/instagram`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Hub-Signature-256': validSig,
      },
      body: tamperedBody,
    });
    assert.equal(tamperedRes.status, 401);

    // 3. Valid rawBody signature -> 200
    const validRes = await fetch(`${baseUrl}/api/webhooks/instagram`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Hub-Signature-256': validSig,
      },
      body: rawBody,
    });
    assert.equal(validRes.status, 200);
  });
});

test('Echo filtering (is_echo: true ignored) and mid deduplication (duplicate webhook processed only once)', async () => {
  resetInstagramBotStoreForTests();
  const appSecret = 'meta_secret_dedupe_test';
  await saveInstagramBotConfig(
    {
      botHandle: 'youtumax',
      appSecret,
      webhookVerifyToken: 'verify_1',
    },
    'test-admin'
  );

  // Pair user_alpha first
  const codeRec = await createInstagramPairingCode('user_alpha');

  await withTestServer(async (baseUrl) => {
    // 1. Echo message (`is_echo: true`) must be ignored even if it contains the pairing code
    const echoPayload = JSON.stringify({
      object: 'instagram',
      entry: [
        {
          id: 'ig_biz_1',
          messaging: [
            {
              sender: { id: 'igsid_echo_bot' },
              message: {
                mid: 'mid_echo_001',
                is_echo: true,
                text: codeRec.code,
              },
            },
          ],
        },
      ],
    });

    const echoRes = await fetch(`${baseUrl}/api/webhooks/instagram`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Hub-Signature-256': signWebhookPayload(echoPayload, appSecret),
      },
      body: echoPayload,
    });
    assert.equal(echoRes.status, 200);
    const echoData = (await echoRes.json()) as {
      actions: Array<{ kind: string; reason?: string }>;
    };
    assert.equal(echoData.actions[0]?.kind, 'ignored');
    assert.equal(echoData.actions[0]?.reason, 'is_echo');
    assert.equal(await getInstagramUserLinkByUserId('user_alpha'), null);

    // 2. Real pairing DM binds igsid_creator_alpha -> user_alpha
    const pairPayload = JSON.stringify({
      object: 'instagram',
      entry: [
        {
          id: 'ig_biz_1',
          messaging: [
            {
              sender: { id: 'igsid_creator_alpha' },
              message: {
                mid: 'mid_pair_001',
                text: `Hey! Here is my code: ${codeRec.code}`,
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
        'X-Hub-Signature-256': signWebhookPayload(pairPayload, appSecret),
      },
      body: pairPayload,
    });
    assert.equal(pairRes.status, 200);
    const link = await getInstagramUserLinkByUserId('user_alpha');
    assert.ok(link);
    assert.equal(link.igsid, 'igsid_creator_alpha');

    // 3. Shared Reel DM with mid_reel_100 creates 1 inbox item; duplicate retry with same mid_reel_100 is deduplicated
    const reelPayload = JSON.stringify({
      object: 'instagram',
      entry: [
        {
          id: 'ig_biz_1',
          messaging: [
            {
              sender: { id: 'igsid_creator_alpha' },
              message: {
                mid: 'mid_reel_100',
                text: 'Adapt this fast cut style for my gym shoot',
                attachments: [
                  {
                    type: 'ig_reel',
                    payload: {
                      url: 'https://www.instagram.com/reel/C9_PUBLIC_REEL/',
                      title: 'Cinematic gym montage',
                    },
                  },
                ],
              },
            },
          ],
        },
      ],
    });

    const firstReelRes = await fetch(`${baseUrl}/api/webhooks/instagram`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Hub-Signature-256': signWebhookPayload(reelPayload, appSecret),
      },
      body: reelPayload,
    });
    assert.equal(firstReelRes.status, 200);
    const firstReelJson = (await firstReelRes.json()) as {
      actions: Array<{ kind: string }>;
    };
    assert.equal(firstReelJson.actions[0]?.kind, 'queued_media');

    // Retry exact same webhook payload (simulating Meta retry)
    const retryReelRes = await fetch(`${baseUrl}/api/webhooks/instagram`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Hub-Signature-256': signWebhookPayload(reelPayload, appSecret),
      },
      body: reelPayload,
    });
    assert.equal(retryReelRes.status, 200);
    const retryReelJson = (await retryReelRes.json()) as {
      actions: Array<{ kind: string; reason?: string }>;
    };
    assert.equal(retryReelJson.actions[0]?.kind, 'duplicate');

    const inboxItems = await listInstagramDmInboxItems('user_alpha');
    assert.equal(inboxItems.length, 1);
    assert.equal(inboxItems[0].status, 'ready');
    assert.equal(inboxItems[0].tailored_concepts_json.length, 3);
  });
});

test('Pairing code lifecycle rejects expired or already-used codes and enforces strict user_id inbox isolation', async () => {
  resetInstagramBotStoreForTests();
  const appSecret = 'meta_secret_isolation_test';
  await saveInstagramBotConfig(
    {
      botHandle: 'youtumax',
      appSecret,
      accessToken: 'IGAA_super_secret_token_a91f',
      webhookVerifyToken: 'verify_isolation_7788',
    },
    'test-admin'
  );

  // Verify secrets are ALWAYS masked to last 4 chars
  const maskedCfg = await getMaskedInstagramBotConfig();
  assert.equal(maskedCfg.accessTokenMasked, '••••a91f');
  assert.equal(maskedCfg.webhookVerifyTokenMasked, '••••7788');
  assert.equal(maskSecretToken('IGAA_super_secret_token_a91f'), '••••a91f');

  // Create an already-expired pairing code (created 20 minutes ago)
  const twentyMinsAgo = Date.now() - 20 * 60 * 1000;
  const expiredCode = await createInstagramPairingCode('user_expired', twentyMinsAgo);

  // Create a valid pairing code for User A using an issued guest session token
  const guestA = sharedGuestTokenStore.issueToken();
  const guestB = sharedGuestTokenStore.issueToken();
  const validCodeA = await createInstagramPairingCode(guestA.payload.gid);

  await withTestServer(async (baseUrl) => {
    // 1. Expired code must be rejected
    const expiredPayload = JSON.stringify({
      object: 'instagram',
      entry: [
        {
          id: '1',
          messaging: [
            {
              sender: { id: 'igsid_expired_attempt' },
              message: { mid: 'mid_exp_1', text: expiredCode.code },
            },
          ],
        },
      ],
    });
    const expRes = await fetch(`${baseUrl}/api/webhooks/instagram`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Hub-Signature-256': signWebhookPayload(expiredPayload, appSecret),
      },
      body: expiredPayload,
    });
    const expData = (await expRes.json()) as {
      actions: Array<{ pairingSuccess?: boolean; reason?: string }>;
    };
    assert.equal(expData.actions[0]?.pairingSuccess, false);
    assert.equal(expData.actions[0]?.reason, 'expired');

    // 2. Consume validCodeA once -> succeeds; reuse validCodeA a second time -> rejected with 'already_used'
    const pairAPayload = JSON.stringify({
      object: 'instagram',
      entry: [
        {
          id: '1',
          messaging: [
            {
              sender: { id: 'igsid_user_a' },
              message: { mid: 'mid_pair_a1', text: validCodeA.code },
            },
          ],
        },
      ],
    });
    await fetch(`${baseUrl}/api/webhooks/instagram`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Hub-Signature-256': signWebhookPayload(pairAPayload, appSecret),
      },
      body: pairAPayload,
    });

    const reuseAPayload = JSON.stringify({
      object: 'instagram',
      entry: [
        {
          id: '1',
          messaging: [
            {
              sender: { id: 'igsid_attacker' },
              message: { mid: 'mid_pair_a2', text: validCodeA.code },
            },
          ],
        },
      ],
    });
    const reuseRes = await fetch(`${baseUrl}/api/webhooks/instagram`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Hub-Signature-256': signWebhookPayload(reuseAPayload, appSecret),
      },
      body: reuseAPayload,
    });
    const reuseData = (await reuseRes.json()) as {
      actions: Array<{ pairingSuccess?: boolean; reason?: string }>;
    };
    assert.equal(reuseData.actions[0]?.pairingSuccess, false);
    assert.equal(reuseData.actions[0]?.reason, 'already_used');

    // 3. Send a Reel DM for User A
    const reelAPayload = JSON.stringify({
      object: 'instagram',
      entry: [
        {
          id: '1',
          messaging: [
            {
              sender: { id: 'igsid_user_a' },
              message: {
                mid: 'mid_reel_a1',
                text: 'https://www.instagram.com/reel/REEL_USER_A/ private note for A',
              },
            },
          ],
        },
      ],
    });
    await fetch(`${baseUrl}/api/webhooks/instagram`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Hub-Signature-256': signWebhookPayload(reelAPayload, appSecret),
      },
      body: reelAPayload,
    });

    // 4. Verify multi-tenant isolation: User A sees 1 item, User B sees 0 items and cannot DELETE User A's item
    const inboxARes = await fetch(`${baseUrl}/api/instagram/inbox`, {
      headers: { Authorization: `Bearer ${guestA.token}` },
    });
    const inboxAData = (await inboxARes.json()) as { items: Array<{ id: string }> };
    assert.equal(inboxAData.items.length, 1);
    const itemAId = inboxAData.items[0].id;

    const inboxBRes = await fetch(`${baseUrl}/api/instagram/inbox`, {
      headers: { Authorization: `Bearer ${guestB.token}` },
    });
    const inboxBData = (await inboxBRes.json()) as { items: Array<{ id: string }> };
    assert.equal(inboxBData.items.length, 0);

    // User B tries to delete User A's item -> 404 Not Found
    const crossDeleteRes = await fetch(`${baseUrl}/api/instagram/inbox/${itemAId}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${guestB.token}` },
    });
    assert.equal(crossDeleteRes.status, 404);
  });
});

test('Part 5: POST /api/internal/workers/instagram-dm enforces constant-time X-Internal-Worker-Secret and processes queued jobs', async () => {
  resetInstagramBotStoreForTests();
  const prevSecret = process.env.INTERNAL_WORKER_SECRET;
  process.env.INTERNAL_WORKER_SECRET = 'super_secret_worker_token_2026';

  try {
    await saveInstagramBotConfig(
      {
        botHandle: 'youtumax',
        appSecret: 'worker_app_secret',
        webhookVerifyToken: 'verify_worker',
      },
      'test-admin'
    );

    const queuedItem = await createInstagramDmInboxItem({
      user_id: 'user_worker_1',
      igsid: 'igsid_worker_1',
      mid: 'mid_worker_001',
      media_type: 'ig_reel',
      source_url: 'https://www.instagram.com/reel/WORKER_REEL_1/',
      sender_note: 'lighting breakdown for my studio setup',
    });

    await withTestServer(async (baseUrl) => {
      // 1. Missing or wrong X-Internal-Worker-Secret -> 401
      const unauthRes = await fetch(`${baseUrl}/api/internal/workers/instagram-dm`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Internal-Worker-Secret': 'wrong_token',
        },
        body: JSON.stringify({
          inboxItemId: queuedItem.id,
        }),
      });
      assert.equal(unauthRes.status, 401);

      // 2. Valid X-Internal-Worker-Secret -> 200 and processes job
      const validRes = await fetch(`${baseUrl}/api/internal/workers/instagram-dm`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Internal-Worker-Secret': 'super_secret_worker_token_2026',
        },
        body: JSON.stringify({
          inboxItemId: queuedItem.id,
        }),
      });
      assert.equal(validRes.status, 200);
      const validData = (await validRes.json()) as {
        processed: boolean;
        item: {
          status: string;
          command_mode: string;
        };
      };
      assert.equal(validData.processed, true);
      assert.equal(validData.item.status, 'ready');
      assert.equal(validData.item.command_mode, 'lighting');
    });
  } finally {
    if (prevSecret === undefined) {
      delete process.env.INTERNAL_WORKER_SECRET;
    } else {
      process.env.INTERNAL_WORKER_SECRET = prevSecret;
    }
  }
});

test('Part 6: Per-user daily quota enforcement replies gracefully without calling Vertex AI when limit is reached', async () => {
  resetInstagramBotStoreForTests();
  const prevQuota = process.env.INSTAGRAM_DM_DAILY_QUOTA;
  process.env.INSTAGRAM_DM_DAILY_QUOTA = '2';

  try {
    let aiModelCallCount = 0;
    const invokeModelSpy = async () => {
      aiModelCallCount += 1;
      return {
        text: JSON.stringify({
          visualBreakdown: {
            formatDetected: 'cinematic_visual',
            hookMechanic: 'Fast cut',
            pacingNotes: '1.5s beats',
            lightingAndFraming: 'Side key',
            whyItWorked: 'Clean contrast',
          },
          tailoredConcepts: [
            {
              title: 'Concept 1',
              productionFormat: 'cinematic_visual',
              hook: '[VISUAL PATTERN INTERRUPT] Macro open',
              angleSummary: 'Angle 1',
              beats: [
                {
                  label: 'Open',
                  timing: '0:00–0:02',
                  visualDirection: 'Macro frame',
                  audioOrDialogue: '[FOLEY] Snap',
                },
                {
                  label: 'Payoff',
                  timing: '0:02–0:06',
                  visualDirection: 'Wide frame',
                  audioOrDialogue: '[AMBIENCE] Room tone',
                },
              ],
            },
            {
              title: 'Concept 2',
              productionFormat: 'voiceover_broll',
              hook: 'Hook 2',
              angleSummary: 'Angle 2',
              beats: [
                {
                  label: 'Open',
                  timing: '0:00–0:03',
                  visualDirection: 'Frame 1',
                  audioOrDialogue: 'Line 1',
                },
                {
                  label: 'Payoff',
                  timing: '0:03–0:07',
                  visualDirection: 'Frame 2',
                  audioOrDialogue: 'Line 2',
                },
              ],
            },
            {
              title: 'Concept 3',
              productionFormat: 'text_over_broll',
              hook: 'Hook 3',
              angleSummary: 'Angle 3',
              beats: [
                {
                  label: 'Open',
                  timing: '0:00–0:03',
                  visualDirection: 'Frame 1',
                  audioOrDialogue: '[INSTRUMENTAL] Beat',
                },
                {
                  label: 'Payoff',
                  timing: '0:03–0:07',
                  visualDirection: 'Frame 2',
                  audioOrDialogue: '[INSTRUMENTAL] Beat',
                },
              ],
            },
          ],
        }),
      };
    };

    const userId = 'quota_test_user_1';

    // DMs 1 and 2 are within daily quota of 2 -> AI model is invoked
    for (let i = 1; i <= 2; i += 1) {
      const item = await createInstagramDmInboxItem({
        user_id: userId,
        igsid: 'igsid_quota_1',
        mid: `mid_quota_${i}`,
        media_type: 'ig_reel',
        source_url: `https://www.instagram.com/reel/QUOTA_${i}/`,
        sender_note: 'standard breakdown',
      });
      const res = await processIncomingInstagramDm({
        inboxItem: item,
        quotaLimitOverride: 2,
        invokeModelFn: invokeModelSpy,
        fetchImpl: (async () =>
          new Response(JSON.stringify({ message_id: `m_${i}` }), { status: 200 })) as unknown as typeof fetch,
      });
      assert.equal(res.status, 'ready');
    }
    assert.equal(aiModelCallCount, 2);

    // DM 3 exceeds the 2/day quota -> replies gracefully without invoking AI model
    const item3 = await createInstagramDmInboxItem({
      user_id: userId,
      igsid: 'igsid_quota_1',
      mid: 'mid_quota_3',
      media_type: 'ig_reel',
      source_url: 'https://www.instagram.com/reel/QUOTA_3/',
      sender_note: 'standard breakdown',
    });
    const res3 = await processIncomingInstagramDm({
      inboxItem: item3,
      quotaLimitOverride: 2,
      invokeModelFn: invokeModelSpy,
      fetchImpl: (async () =>
        new Response(JSON.stringify({ message_id: 'm_3' }), { status: 200 })) as unknown as typeof fetch,
    });

    assert.equal(aiModelCallCount, 2, 'AI model must NOT be called once daily quota is reached');
    assert.match(
      res3.bot_reply_preview || '',
      /reached today's 2 Reel analysis limit/i
    );
  } finally {
    if (prevQuota === undefined) {
      delete process.env.INSTAGRAM_DM_DAILY_QUOTA;
    } else {
      process.env.INSTAGRAM_DM_DAILY_QUOTA = prevQuota;
    }
  }
});

test('Part 6: Meta Data Deletion callback POST /api/webhooks/instagram/data-deletion verifies signed_request HMAC and purges all user records', async () => {
  resetInstagramBotStoreForTests();
  const appSecret = 'meta_data_deletion_secret_2026';
  await saveInstagramBotConfig(
    {
      botHandle: 'youtumax',
      appSecret,
      webhookVerifyToken: 'verify_deletion',
    },
    'test-admin'
  );

  // Pair user and create an inbox item for igsid_delete_me
  const pairCode = await createInstagramPairingCode('user_delete_me');

  await withTestServer(async (baseUrl) => {
    const pairPayload = JSON.stringify({
      object: 'instagram',
      entry: [
        {
          id: '1',
          messaging: [
            {
              sender: { id: 'igsid_delete_me' },
              message: { mid: 'mid_del_pair', text: pairCode.code },
            },
          ],
        },
      ],
    });
    await fetch(`${baseUrl}/api/webhooks/instagram`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Hub-Signature-256': signWebhookPayload(pairPayload, appSecret),
      },
      body: pairPayload,
    });

    await createInstagramDmInboxItem({
      user_id: 'user_delete_me',
      igsid: 'igsid_delete_me',
      mid: 'mid_del_reel_1',
      media_type: 'ig_reel',
      source_url: 'https://www.instagram.com/reel/DEL_1/',
      sender_note: 'test deletion',
    });

    assert.ok(await getInstagramUserLinkByUserId('user_delete_me'));
    assert.equal((await listInstagramDmInboxItems('user_delete_me')).length, 1);

    // 1. Tampered signed_request must be rejected with 401
    const validSignedReq = createMetaSignedRequest(
      { user_id: 'igsid_delete_me', algorithm: 'HMAC-SHA256', issued_at: Math.floor(Date.now() / 1000) },
      appSecret
    );
    assert.equal(
      verifyAndParseMetaSignedRequest({
        signedRequest: validSignedReq,
        appSecret: 'wrong_secret',
      }).valid,
      false
    );

    const tamperedRes = await fetch(`${baseUrl}/api/webhooks/instagram/data-deletion`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ signed_request: `${validSignedReq}tampered` }),
    });
    assert.equal(tamperedRes.status, 401);

    // 2. Valid signed_request deletes all links, inbox items, pairing codes, and thumbnails and returns { url, confirmation_code }
    const validRes = await fetch(`${baseUrl}/api/webhooks/instagram/data-deletion`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ signed_request: validSignedReq }),
    });
    assert.equal(validRes.status, 200);
    const body = (await validRes.json()) as { url: string; confirmation_code: string };
    assert.ok(body.confirmation_code.startsWith('del_'));
    assert.match(body.url, /\/api\/webhooks\/instagram\/data-deletion\/status\?code=del_/);

    // Verify all records for igsid_delete_me / user_delete_me are gone
    assert.equal(await getInstagramUserLinkByUserId('user_delete_me'), null);
    assert.equal((await listInstagramDmInboxItems('user_delete_me')).length, 0);

    // Verify confirmation status URL returns completed status on the test server
    const parsedUrl = new URL(body.url);
    const statusRes = await fetch(`${baseUrl}${parsedUrl.pathname}${parsedUrl.search}`);
    assert.equal(statusRes.status, 200);
    const statusData = (await statusRes.json()) as { status: string; confirmation_code: string };
    assert.equal(statusData.status, 'completed');
    assert.equal(statusData.confirmation_code, body.confirmation_code);
  });
});

test('Admin-only credential endpoints reject non-admin and guest callers with 401/403', async () => {
  resetInstagramBotStoreForTests();
  const guest = sharedGuestTokenStore.issueToken();

  await withTestServer(async (baseUrl) => {
    // Guest token attempting to read central Instagram bot config -> rejected (403)
    const getConfigRes = await fetch(`${baseUrl}/api/admin/instagram/config`, {
      headers: { Authorization: `Bearer ${guest.token}` },
    });
    assert.ok(
      getConfigRes.status === 401 || getConfigRes.status === 403,
      `Expected 401/403 for guest GET /api/admin/instagram/config, got ${getConfigRes.status}`
    );

    // Guest token attempting to overwrite central Instagram bot credentials -> rejected (403)
    const postConfigRes = await fetch(`${baseUrl}/api/admin/instagram/config`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${guest.token}`,
      },
      body: JSON.stringify({
        botHandle: 'hijacked_handle',
        accessToken: 'IGAA_attacker',
      }),
    });
    assert.ok(
      postConfigRes.status === 401 || postConfigRes.status === 403,
      `Expected 401/403 for guest POST /api/admin/instagram/config, got ${postConfigRes.status}`
    );

    // Unauthenticated request to usage-ledger -> rejected (401)
    const ledgerRes = await fetch(`${baseUrl}/api/admin/instagram/usage-ledger`);
    assert.ok(
      ledgerRes.status === 401 || ledgerRes.status === 403,
      `Expected 401/403 for unauthenticated GET /api/admin/instagram/usage-ledger, got ${ledgerRes.status}`
    );

    // Guest token attempting to test or simulate admin bot actions -> rejected (401/403)
    const testConnRes = await fetch(`${baseUrl}/api/admin/instagram/test`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${guest.token}`,
      },
      body: JSON.stringify({}),
    });
    assert.ok(
      testConnRes.status === 401 || testConnRes.status === 403,
      `Expected 401/403 for guest POST /api/admin/instagram/test, got ${testConnRes.status}`
    );

    const simulateRes = await fetch(`${baseUrl}/api/admin/instagram/simulate`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${guest.token}`,
      },
      body: JSON.stringify({ mode: 'reel_dm' }),
    });
    assert.ok(
      simulateRes.status === 401 || simulateRes.status === 403,
      `Expected 401/403 for guest POST /api/admin/instagram/simulate, got ${simulateRes.status}`
    );

    // Non-admin GET /api/instagram/status works for pairing detection and NEVER leaks secrets
    await saveInstagramBotConfig(
      {
        botHandle: 'youtumax',
        accessToken: 'IGAA_super_secret_token_9999',
        appSecret: 'meta_secret_do_not_leak',
        webhookVerifyToken: 'verify_secret_do_not_leak',
      },
      'test-admin'
    );
    const statusRes = await fetch(`${baseUrl}/api/instagram/status`, {
      headers: { Authorization: `Bearer ${guest.token}` },
    });
    assert.equal(statusRes.status, 200);
    const statusRaw = await statusRes.text();
    assert.equal(statusRaw.includes('IGAA_super_secret_token_9999'), false);
    assert.equal(statusRaw.includes('meta_secret_do_not_leak'), false);
    assert.equal(statusRaw.includes('verify_secret_do_not_leak'), false);
    assert.equal(statusRaw.includes('accessToken'), false);
    assert.equal(statusRaw.includes('appSecret'), false);
    assert.equal(statusRaw.includes('webhookVerifyToken'), false);
  });
});

test('Unified Login non-secret defaults, 3-tier priority (Settings > env > defaults), and secret isolation', async () => {
  resetInstagramBotStoreForTests();
  const savedEnv = {
    INSTAGRAM_BOT_HANDLE: process.env.INSTAGRAM_BOT_HANDLE,
    INSTAGRAM_IG_ACCOUNT_ID: process.env.INSTAGRAM_IG_ACCOUNT_ID,
    INSTAGRAM_LOGIN_CONFIG_ID: process.env.INSTAGRAM_LOGIN_CONFIG_ID,
    INSTAGRAM_WEBHOOK_VERIFY_TOKEN: process.env.INSTAGRAM_WEBHOOK_VERIFY_TOKEN,
    INSTAGRAM_ACCESS_TOKEN: process.env.INSTAGRAM_ACCESS_TOKEN,
    INSTAGRAM_APP_SECRET: process.env.INSTAGRAM_APP_SECRET,
    INSTAGRAM_DM_DAILY_QUOTA: process.env.INSTAGRAM_DM_DAILY_QUOTA,
  };

  try {
    delete process.env.INSTAGRAM_BOT_HANDLE;
    delete process.env.INSTAGRAM_IG_ACCOUNT_ID;
    delete process.env.INSTAGRAM_LOGIN_CONFIG_ID;
    delete process.env.INSTAGRAM_WEBHOOK_VERIFY_TOKEN;
    delete process.env.INSTAGRAM_ACCESS_TOKEN;
    delete process.env.INSTAGRAM_APP_SECRET;
    delete process.env.INSTAGRAM_DM_DAILY_QUOTA;

    // Tier 3: Non-secret defaults (secrets strictly empty, never hardcoded)
    const defaults = await getInstagramBotConfig();
    assert.equal(defaults.bot_handle, DEFAULT_INSTAGRAM_BOT_HANDLE);
    assert.equal(defaults.bot_handle, 'youtumaxapp');
    assert.equal(defaults.ig_account_id, DEFAULT_INSTAGRAM_IG_ACCOUNT_ID);
    assert.equal(defaults.ig_account_id, '17841475114186248');
    assert.equal(defaults.login_config_id, DEFAULT_INSTAGRAM_LOGIN_CONFIG_ID);
    assert.equal(defaults.login_config_id, '1888120895693987');
    assert.equal(defaults.webhook_verify_token, DEFAULT_INSTAGRAM_WEBHOOK_VERIFY_TOKEN);
    assert.equal(defaults.webhook_verify_token, 'youtumax_verify_2026_9f3a');
    assert.equal(defaults.access_token, '');
    assert.equal(defaults.app_secret, '');
    assert.equal(getInstagramDmDailyQuotaLimit(), DEFAULT_INSTAGRAM_DM_DAILY_QUOTA);
    assert.equal(getInstagramDmDailyQuotaLimit(), 15);

    // Tier 2: process.env overrides defaults
    process.env.INSTAGRAM_BOT_HANDLE = 'env_handle';
    process.env.INSTAGRAM_IG_ACCOUNT_ID = '99999999999999999';
    process.env.INSTAGRAM_LOGIN_CONFIG_ID = '1111222233334444';
    process.env.INSTAGRAM_WEBHOOK_VERIFY_TOKEN = 'env_verify_tok_123';
    const fromEnv = await getInstagramBotConfig();
    assert.equal(fromEnv.bot_handle, 'env_handle');
    assert.equal(fromEnv.ig_account_id, '99999999999999999');
    assert.equal(fromEnv.login_config_id, '1111222233334444');
    assert.equal(fromEnv.webhook_verify_token, 'env_verify_tok_123');

    // Tier 1: Saved Studio Settings override process.env immediately
    const maskedSaved = await saveInstagramBotConfig(
      {
        botHandle: '@studio_saved_bot',
        igAccountId: '17841475114186248',
        loginConfigId: '1888120895693987',
        accessToken: 'EAA_test_unified_system_token_7788',
        webhookVerifyToken: 'studio_verify_override_99',
      },
      'admin-test'
    );
    assert.equal(maskedSaved.botHandle, 'studio_saved_bot');
    assert.equal(maskedSaved.igAccountId, '17841475114186248');
    assert.equal(maskedSaved.loginConfigId, '1888120895693987');
    assert.equal(maskedSaved.tokenApiMode, 'unified_login');
    assert.equal(maskedSaved.graphApiBaseUrl, 'https://graph.facebook.com/v27.0');
    assert.equal(maskedSaved.accessTokenMasked, '••••7788');
  } finally {
    for (const [k, v] of Object.entries(savedEnv)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  }
});

test('EAA Unified Login auto-routes to graph.facebook.com/v27.0 with numeric IG Account ID (never /me) while IGAA routes to graph.instagram.com/v21.0', async () => {
  // 1. EAA with explicit numeric ID -> graph.facebook.com/v27.0/{id}
  const eaaTarget = resolveInstagramGraphApiTarget({
    accessToken: 'EAAUnifiedTokenExample1234',
    igAccountId: '17841475114186248',
  });
  assert.equal(eaaTarget.apiMode, 'unified_login');
  assert.equal(eaaTarget.baseUrl, 'https://graph.facebook.com/v27.0');
  assert.equal(
    eaaTarget.messagesEndpoint,
    'https://graph.facebook.com/v27.0/17841475114186248/messages'
  );
  assert.equal(
    eaaTarget.profileTestEndpoint,
    'https://graph.facebook.com/v27.0/17841475114186248?fields=id,username'
  );

  // 2. EAA with "me" or empty ID -> NEVER uses /me, falls back to default numeric IG Account ID
  const eaaNoMe = resolveInstagramGraphApiTarget({
    accessToken: 'EAAUnifiedTokenNoMe5678',
    igAccountId: 'me',
  });
  assert.equal(eaaNoMe.igAccountId, '17841475114186248');
  assert.equal(eaaNoMe.messagesEndpoint.includes('/me/'), false);
  assert.equal(
    eaaNoMe.messagesEndpoint,
    'https://graph.facebook.com/v27.0/17841475114186248/messages'
  );

  // 3. IGAA legacy token -> graph.instagram.com/v21.0
  const igaaTarget = resolveInstagramGraphApiTarget({
    accessToken: 'IGAALegacyTokenExample9999',
    igAccountId: 'me',
  });
  assert.equal(igaaTarget.apiMode, 'instagram_login');
  assert.equal(igaaTarget.baseUrl, 'https://graph.instagram.com/v21.0');
  assert.equal(igaaTarget.messagesEndpoint, 'https://graph.instagram.com/v21.0/me/messages');
  assert.equal(
    igaaTarget.profileTestEndpoint,
    'https://graph.instagram.com/v21.0/me?fields=id,username'
  );

  // 4. Outbound sendInstagramBotTextReply hits exact Graph API endpoint for EAA vs IGAA
  resetInstagramBotStoreForTests();
  const capturedUrls: string[] = [];
  const mockFetch = (async (input: string | URL | Request) => {
    capturedUrls.push(String(input));
    return new Response(JSON.stringify({ message_id: 'm_ok' }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  }) as typeof fetch;

  await saveInstagramBotConfig(
    {
      accessToken: 'EAA_live_unified_token_abcd',
      igAccountId: 'me', // intentionally "me" to verify it never hits /me for EAA
    },
    'test-admin'
  );
  const eaaSendRes = await sendInstagramBotTextReply({
    recipientIgsid: 'igsid_user_1',
    text: 'Unified login reply',
    fetchImpl: mockFetch,
  });
  assert.equal(eaaSendRes.sentLive, true);
  assert.equal(
    capturedUrls[0],
    'https://graph.facebook.com/v27.0/17841475114186248/messages'
  );

  await saveInstagramBotConfig(
    {
      accessToken: 'IGAA_live_legacy_token_efgh',
      igAccountId: 'me',
    },
    'test-admin'
  );
  const igaaSendRes = await sendInstagramBotTextReply({
    recipientIgsid: 'igsid_user_2',
    text: 'Legacy IGAA reply',
    fetchImpl: mockFetch,
  });
  assert.equal(igaaSendRes.sentLive, true);
  assert.equal(capturedUrls[1], 'https://graph.instagram.com/v21.0/me/messages');
});

test('GET /api/webhooks/instagram trims whitespace and accepts saved token, env token, or default youtumax_verify_2026_9f3a with text/plain challenge', async () => {
  resetInstagramBotStoreForTests();
  const prevEnvVerify = process.env.INSTAGRAM_WEBHOOK_VERIFY_TOKEN;

  try {
    process.env.INSTAGRAM_WEBHOOK_VERIFY_TOKEN = '  env_verify_token_trim_me  ';
    await saveInstagramBotConfig(
      {
        webhookVerifyToken: '  studio_verify_token_trim_me  ',
      },
      'test-admin'
    );

    await withTestServer(async (baseUrl) => {
      // 1. Saved Studio Settings token (with surrounding whitespace)
      const resSaved = await fetch(
        `${baseUrl}/api/webhooks/instagram?hub.mode=subscribe&hub.verify_token=${encodeURIComponent(
          '  studio_verify_token_trim_me  '
        )}&hub.challenge=chal_saved_1`
      );
      assert.equal(resSaved.status, 200);
      assert.ok((resSaved.headers.get('content-type') || '').includes('text/plain'));
      assert.equal(await resSaved.text(), 'chal_saved_1');

      // 2. process.env.INSTAGRAM_WEBHOOK_VERIFY_TOKEN
      const resEnv = await fetch(
        `${baseUrl}/api/webhooks/instagram?hub.mode=subscribe&hub.verify_token=env_verify_token_trim_me&hub.challenge=chal_env_2`
      );
      assert.equal(resEnv.status, 200);
      assert.ok((resEnv.headers.get('content-type') || '').includes('text/plain'));
      assert.equal(await resEnv.text(), 'chal_env_2');

      // 3. Default verify token "youtumax_verify_2026_9f3a" (with spaces)
      const resDefault = await fetch(
        `${baseUrl}/api/webhooks/instagram?hub.mode=subscribe&hub.verify_token=${encodeURIComponent(
          ' youtumax_verify_2026_9f3a '
        )}&hub.challenge=chal_default_3`
      );
      assert.equal(resDefault.status, 200);
      assert.ok((resDefault.headers.get('content-type') || '').includes('text/plain'));
      assert.equal(await resDefault.text(), 'chal_default_3');

      // 4. Invalid token still rejected with 403
      const resBad = await fetch(
        `${baseUrl}/api/webhooks/instagram?hub.mode=subscribe&hub.verify_token=totally_wrong&hub.challenge=chal_bad_4`
      );
      assert.equal(resBad.status, 403);
    });
  } finally {
    if (prevEnvVerify === undefined) delete process.env.INSTAGRAM_WEBHOOK_VERIFY_TOKEN;
    else process.env.INSTAGRAM_WEBHOOK_VERIFY_TOKEN = prevEnvVerify;
  }
});

test('GCS_MEDIA_BUCKET and CLOUD_TASKS_QUEUE_PATH treat empty, none, off, and disabled (case-insensitive) as unset', async () => {
  for (const disabledVal of ['', '   ', 'none', 'NONE', 'off', 'Off', 'disabled', 'DISABLED']) {
    assert.equal(resolveOptionalInfraEnv(disabledVal), null);
  }
  assert.equal(resolveOptionalInfraEnv('  my-bucket-123  '), 'my-bucket-123');

  const prevBucket = process.env.GCS_MEDIA_BUCKET;
  const prevQueue = process.env.CLOUD_TASKS_QUEUE_PATH;

  try {
    resetInstagramMediaStorageForTests();
    resetInstagramBotStoreForTests();
    process.env.GCS_MEDIA_BUCKET = 'Disabled';
    process.env.CLOUD_TASKS_QUEUE_PATH = 'NONE';

    const clip = await stageEphemeralDmClip({
      userId: 'user_opt_env',
      mid: 'mid_opt_env_1',
      buffer: Buffer.from('fake-mp4-bytes'),
    });
    assert.equal(clip.gcsPath, null);
    await clip.purge();

    const thumb = await storeDmKeyframeThumbnail({
      userId: 'user_opt_env',
      inboxItemId: 'item_opt_env_1',
      mediaType: 'ig_reel',
    });
    assert.equal(thumb.gcsPath, null);

    // Pair user & verify DM event dispatches strictly in_process when CLOUD_TASKS_QUEUE_PATH="NONE"
    const codeRec = await createInstagramPairingCode('user_opt_env');
    await handleInstagramMessagingEvent({
      messagingEvent: {
        sender: { id: 'igsid_opt_env' },
        message: { mid: 'mid_pair_opt_1', text: codeRec.code },
      },
      isSimulated: true,
      awaitProcessing: true,
    });
    const reelAction = await handleInstagramMessagingEvent({
      messagingEvent: {
        sender: { id: 'igsid_opt_env' },
        message: {
          mid: 'mid_reel_opt_2',
          text: 'https://www.instagram.com/reel/OptEnvCheck123/',
        },
      },
      isSimulated: true,
      awaitProcessing: true,
      invokeModelFn: async () => ({
        text: JSON.stringify({
          visualBreakdown: {
            formatDetected: 'cinematic_visual',
            hookMechanic: 'Fast match cut',
            pacingNotes: '1.2s cuts',
            lightingAndFraming: 'Side key',
            whyItWorked: 'Clean contrast',
          },
          tailoredConcepts: [
            {
              title: 'Concept A',
              productionFormat: 'cinematic_visual',
              hook: 'Open on motion',
              angleSummary: 'Visual proof',
              beats: [
                {
                  timing: '0:00-0:03',
                  label: 'Hook',
                  visualDirection: 'Close-up',
                  audioOrDialogue: 'Foley hit',
                },
              ],
            },
          ],
        }),
      }),
    });
    assert.equal(reelAction.dispatchedVia, 'in_process');
  } finally {
    if (prevBucket === undefined) delete process.env.GCS_MEDIA_BUCKET;
    else process.env.GCS_MEDIA_BUCKET = prevBucket;
    if (prevQueue === undefined) delete process.env.CLOUD_TASKS_QUEUE_PATH;
    else process.env.CLOUD_TASKS_QUEUE_PATH = prevQueue;
  }
});

test('4-digit numeric pairing codes (1000-9999), Unified Login entry.changes[] parsing, non-blocking reply failures, and Recent Webhook Activity log', async () => {
  resetInstagramBotStoreForTests();
  const appSecret = 'unified_changes_secret_2026';
  await saveInstagramBotConfig(
    {
      botHandle: 'youtumaxapp',
      igAccountId: '17841475114186248',
      accessToken: 'EAA_unified_token_for_reply_test',
      appSecret,
      webhookVerifyToken: 'youtumax_verify_2026_9f3a',
    },
    'test-admin'
  );

  // 1. 4-digit code format (1000-9999) + prior unused code invalidation on regenerate
  const firstCode = await createInstagramPairingCode('user_unified_1');
  assert.match(firstCode.code, /^\d{4}$/);
  assert.ok(Number(firstCode.code) >= 1000 && Number(firstCode.code) <= 9999);

  const secondCode = await createInstagramPairingCode('user_unified_1');
  assert.match(secondCode.code, /^\d{4}$/);
  assert.ok(Number(secondCode.code) >= 1000 && Number(secondCode.code) <= 9999);

  // Confirm IGAA uses /me/messages even when igAccountId is numeric
  const igaaWithNumericId = resolveInstagramGraphApiTarget({
    accessToken: 'IGAA_legacy_token_xyz',
    igAccountId: '17841475114186248',
  });
  assert.equal(igaaWithNumericId.messagesEndpoint, 'https://graph.instagram.com/v21.0/me/messages');

  // Direct parser check on Unified Login entry[].changes[] (`field: "messages"`)
  const extracted = extractMessagingEventsFromWebhookEntry({
    id: '17841475114186248',
    changes: [
      {
        field: 'messages',
        value: {
          sender: { id: 'igsid_unified_user' },
          recipient: { id: '17841475114186248' },
          message: { mid: 'mid_chg_1', text: `  ${secondCode.code}  ` },
        },
      },
      {
        field: 'comments',
        value: { id: 'ignored_comment' },
      },
    ],
  });
  assert.equal(extracted.sawChanges, true);
  assert.equal(extracted.events.length, 1);

  // Build test server whose outbound Meta Graph API reply deliberately fails with HTTP 500
  const app = express();
  app.use(
    express.json({
      limit: '16mb',
      verify: (req, _res, buf) => {
        const rawReq = req as RawBodyRequest;
        if ((rawReq.originalUrl || rawReq.url || '').toLowerCase().startsWith('/api/webhooks/instagram')) {
          rawReq.rawBody = Buffer.from(buf);
        }
      },
    })
  );
  app.use(
    createInstagramBotRouter({
      awaitWebhookProcessing: true,
      fetchImpl: (async () =>
        new Response(JSON.stringify({ error: { message: 'Mock Graph API 500 error' } }), {
          status: 500,
          headers: { 'Content-Type': 'application/json' },
        })) as unknown as typeof fetch,
    })
  );

  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address() as { port: number };
  const baseUrl = `http://127.0.0.1:${addr.port}`;

  try {
    // 2. Bad HMAC signature -> 401 and recorded in Recent Webhook Activity log
    const badSigRes = await fetch(`${baseUrl}/api/webhooks/instagram`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Hub-Signature-256': 'sha256=' + '0'.repeat(64),
      },
      body: JSON.stringify({ object: 'instagram', entry: [] }),
    });
    assert.equal(badSigRes.status, 401);

    // 3. Random 4-digit number in normal DM ("See you in 2099!") must NOT trigger false pairing
    const randomNumPayload = JSON.stringify({
      object: 'instagram',
      entry: [
        {
          id: '17841475114186248',
          changes: [
            {
              field: 'messages',
              value: {
                sender: { id: 'igsid_random_chatter' },
                message: { mid: 'mid_random_num_1', text: 'See you in 2099 at the studio!' },
              },
            },
          ],
        },
      ],
    });
    const randomRes = await fetch(`${baseUrl}/api/webhooks/instagram`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Hub-Signature-256': signWebhookPayload(randomNumPayload, appSecret),
      },
      body: randomNumPayload,
    });
    assert.equal(randomRes.status, 200);
    const randomJson = (await randomRes.json()) as {
      actions: Array<{ kind: string; reason?: string }>;
    };
    assert.equal(randomJson.actions[0]?.kind, 'ignored');
    assert.equal(await getInstagramUserLinkByUserId('user_unified_1'), null);

    // 4. Delivery receipt ignored cleanly
    const deliveryPayload = JSON.stringify({
      object: 'instagram',
      entry: [
        {
          id: '17841475114186248',
          messaging: [
            {
              sender: { id: 'igsid_unified_user' },
              delivery: { mids: ['mid_prev'] },
            },
          ],
        },
      ],
    });
    const deliveryRes = await fetch(`${baseUrl}/api/webhooks/instagram`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Hub-Signature-256': signWebhookPayload(deliveryPayload, appSecret),
      },
      body: deliveryPayload,
    });
    assert.equal(deliveryRes.status, 200);
    const deliveryJson = (await deliveryRes.json()) as {
      actions: Array<{ kind: string; reason?: string }>;
    };
    assert.equal(deliveryJson.actions[0]?.kind, 'ignored');
    assert.equal(deliveryJson.actions[0]?.reason, 'delivery_receipt');

    // 5. Valid 4-digit pairing via Unified Login entry[].changes[] succeeds EVEN WHEN outbound Graph API returns 500
    const pairChangesPayload = JSON.stringify({
      object: 'instagram',
      entry: [
        {
          id: '17841475114186248',
          changes: [
            {
              field: 'messages',
              value: {
                sender: { id: 'igsid_unified_user' },
                message: { mid: 'mid_pair_unified_1', text: `  ${secondCode.code}  ` },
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
        'X-Hub-Signature-256': signWebhookPayload(pairChangesPayload, appSecret),
      },
      body: pairChangesPayload,
    });
    assert.equal(pairRes.status, 200);
    const pairJson = (await pairRes.json()) as {
      actions: Array<{
        kind: string;
        pairingSuccess?: boolean;
        matchedCode?: string;
        outboundReplyStatus?: string;
      }>;
    };
    assert.equal(pairJson.actions[0]?.kind, 'pairing');
    assert.equal(pairJson.actions[0]?.pairingSuccess, true);
    assert.equal(pairJson.actions[0]?.matchedCode, secondCode.code);
    assert.equal(pairJson.actions[0]?.outboundReplyStatus, 'failed');

    // Pairing MUST already be persisted as Connected despite outbound reply 500
    const persistedLink = await getInstagramUserLinkByUserId('user_unified_1');
    assert.ok(persistedLink);
    assert.equal(persistedLink.igsid, 'igsid_unified_user');

    // 6. Recent Webhook Activity logs captured newest-first (both the 200 pairing w/ outbound error and the earlier 401 signature failure)
    const logs = await listInstagramWebhookLogs(10);
    assert.ok(logs.length >= 4);
    assert.equal(logs[0].http_status, 200);
    assert.equal(logs[0].signature_valid, true);
    assert.equal(logs[0].sender_igsid, 'igsid_unified_user');
    assert.equal(logs[0].matched_code, secondCode.code);
    assert.equal(logs[0].outbound_reply_status, 'failed');
    assert.match(logs[0].outbound_reply_error || '', /HTTP 500/);
    assert.equal(logs[0].payload_format, 'changes');

    const sigFailLog = logs.find((l) => l.http_status === 401);
    assert.ok(sigFailLog);
    assert.equal(sigFailLog.signature_valid, false);
    assert.equal(sigFailLog.signature_detail, 'hmac_mismatch');

    // 7. Admin-only endpoint GET /api/admin/instagram/webhook-logs rejects guest tokens
    const guest = sharedGuestTokenStore.issueToken();
    const guestLogsRes = await fetch(`${baseUrl}/api/admin/instagram/webhook-logs`, {
      headers: { Authorization: `Bearer ${guest.token}` },
    });
    assert.ok(guestLogsRes.status === 401 || guestLogsRes.status === 403);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

test('Flexible Meta DM shapes (from object, text.body, msgObj.id fallback), unmatched short code diagnostics, and dynamic callbackUrl', async () => {
  resetInstagramBotStoreForTests();

  // 1. Dynamic webhook callback URL prefers public domain env vars and falls back safely when unset
  assert.equal(
    resolveLiveWebhookCallbackUrl({ APP_PUBLIC_URL: 'https://youtumax.com/' }),
    'https://youtumax.com/api/webhooks/instagram'
  );
  assert.equal(
    resolveLiveWebhookCallbackUrl({ RAILWAY_PUBLIC_DOMAIN: 'app.youtumax.com' }),
    'https://app.youtumax.com/api/webhooks/instagram'
  );
  assert.equal(
    resolveLiveWebhookCallbackUrl({}),
    'https://revencofilms.ai.studio/api/webhooks/instagram'
  );

  // 2. Unified Login changes[].value.messages[] with from as { id }, text as { body }, and id fallback for mid
  const codeRec = await createInstagramPairingCode('user_flex_shape');
  const extracted = extractMessagingEventsFromWebhookEntry({
    id: '0',
    changes: [
      {
        field: 'messages',
        value: {
          messages: [
            {
              id: 'wamid_or_ig_mid_1',
              from: { id: 99887766 },
              text: { body: `\u200B#${codeRec.code}\u200B` },
            },
          ],
        },
      },
    ],
  });
  assert.equal(extracted.sawChanges, true);
  assert.equal(extracted.events.length, 1);

  const action = await handleInstagramMessagingEvent({
    messagingEvent: extracted.events[0],
    isSimulated: true,
    awaitProcessing: true,
  });
  assert.equal(action.kind, 'pairing');
  assert.equal(action.pairingSuccess, true);
  assert.equal(action.mid, 'wamid_or_ig_mid_1');
  assert.equal(action.senderIgsid, '99887766');
  assert.equal(action.linkedUserId, 'user_flex_shape');

  // 3. Unmatched 4-digit code in a short pairing-intent phrase logs reason='not_found' instead of dropping silently
  const unmatched = await handleInstagramMessagingEvent({
    messagingEvent: {
      sender: { id: '55443322' },
      message: { mid: 'mid_unmatched_code_1', text: 'my code 0000' },
    },
    isSimulated: true,
    awaitProcessing: true,
  });
  assert.equal(unmatched.kind, 'pairing');
  assert.equal(unmatched.pairingSuccess, false);
  assert.equal(unmatched.reason, 'not_found');
  assert.equal(unmatched.matchedCode, '0000');
});



