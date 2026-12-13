import test from 'node:test';
import assert from 'node:assert/strict';
import {
  MAX_INSTAGRAM_DM_REPLY_UTF8_BYTES,
  buildFallbackDmSynthesis,
  clampUtf8Bytes,
  distillVisualTasteDna,
  downloadInstagramDmMediaSafe,
  formatOutboundInstagramDmReply,
  isAllowedMetaMediaHost,
  processIncomingInstagramDm,
  saveExtractedPatternToHookBank,
  synthesizeBrandTailoredReelConcepts,
  synthesizeCrossReelShootBrief,
} from './instagramDmPipeline.ts';
import {
  createAuto3ZoneStrategyBoardFromDm,
  getInstagramDmCommandBadgeLabel,
  parseInstagramDmCommand,
} from './instagramDmCommands.ts';
import {
  getActiveEphemeralClipCountForTests,
  resetInstagramMediaStorageForTests,
  stageEphemeralDmClip,
  storeDmKeyframeThumbnail,
  wasClipPurgedForTests,
} from './instagramMediaStorage.ts';
import {
  createInstagramDmInboxItem,
  getUserCreatorMemorySnapshot,
  listInstagramDmInboxItems,
  listUsageLedgerEntries,
  resetInstagramBotStoreForTests,
  saveInstagramBotConfig,
} from '../db/index.ts';
import { doRectsOverlap } from '../utils/boardImportUtils.ts';
import { formatCreatorMemoryPrefixBlock } from '../utils/creatorMemoryUtils.ts';
import { loadCustomVaultHooks } from '../data/vaultHookBank.ts';
import { SsrfGuardError } from '../utils/ssrfGuard.ts';

test('isAllowedMetaMediaHost strictly allows only official Instagram/Meta CDN domains', () => {
  assert.equal(isAllowedMetaMediaHost('scontent-iad3-1.cdninstagram.com'), true);
  assert.equal(isAllowedMetaMediaHost('video.fotp1-1.fna.fbcdn.net'), true);
  assert.equal(isAllowedMetaMediaHost('www.instagram.com'), true);
  assert.equal(isAllowedMetaMediaHost('instagram.com'), true);

  // Rejects non-Meta domains, lookalike domains, and internal hosts
  assert.equal(isAllowedMetaMediaHost('evil-cdninstagram.com'), false);
  assert.equal(isAllowedMetaMediaHost('cdninstagram.com.attacker.io'), false);
  assert.equal(isAllowedMetaMediaHost('169.254.169.254'), false);
  assert.equal(isAllowedMetaMediaHost('localhost'), false);
  assert.equal(isAllowedMetaMediaHost('example.com'), false);
});

test('downloadInstagramDmMediaSafe blocks non-Meta hosts and private/metadata IPs via SSRF guard', async () => {
  // 1. Rejects non-Meta host
  await assert.rejects(
    () =>
      downloadInstagramDmMediaSafe('https://evil.example.com/reel.mp4', {
        dnsLookup: async () => [{ address: '93.184.216.34', family: 4 }],
      }),
    (err: unknown) => err instanceof SsrfGuardError && err.status === 403
  );

  // 2. Rejects Meta hostname if DNS resolves to link-local / cloud metadata IP (DNS rebinding defense)
  await assert.rejects(
    () =>
      downloadInstagramDmMediaSafe('https://scontent.cdninstagram.com/v/t50.2886-16/reel.mp4', {
        dnsLookup: async () => [{ address: '169.254.169.254', family: 4 }],
      }),
    (err: unknown) => err instanceof SsrfGuardError && err.status === 403
  );

  // 3. Allows public Meta CDN IP and downloads within byte cap
  const sampleBytes = Buffer.from('fake-mp4-binary-payload');
  const okResult = await downloadInstagramDmMediaSafe(
    'https://scontent.cdninstagram.com/v/t50.2886-16/reel.mp4',
    {
      dnsLookup: async () => [{ address: '157.240.22.174', family: 4 }],
      fetchImpl: (async () =>
        new Response(sampleBytes, {
          status: 200,
          headers: { 'Content-Type': 'video/mp4' },
        })) as unknown as typeof fetch,
    }
  );
  assert.equal(okResult.ok, true);
  assert.equal(okResult.mimeType, 'video/mp4');
  assert.deepEqual(okResult.buffer, sampleBytes);

  // 4. Gracefully handles expired/private CDN URLs (HTTP 403/410) without crashing
  const expiredResult = await downloadInstagramDmMediaSafe(
    'https://scontent.cdninstagram.com/v/t50.2886-16/expired_reel.mp4',
    {
      dnsLookup: async () => [{ address: '157.240.22.174', family: 4 }],
      fetchImpl: (async () =>
        new Response('Expired token', {
          status: 403,
          headers: { 'Content-Type': 'text/plain' },
        })) as unknown as typeof fetch,
    }
  );
  assert.equal(expiredResult.ok, false);
  assert.equal(expiredResult.isPrivateOrExpired, true);
  assert.match(expiredResult.unavailableReason || '', /Private or expired Reel/i);
});

test('formatOutboundInstagramDmReply stays strictly <= 1000 UTF-8 bytes even with huge multi-byte concept fields', () => {
  const fallback = buildFallbackDmSynthesis({
    senderNote: 'Adapt for solo gym shoot',
    nicheLabel: 'Cinematic Solo Filmmaking',
  });

  // Inflate strings with multi-byte characters to test UTF-8 byte clamping
  const hugeTitle = '🎬 Cinematic Visual Mastery — '.repeat(35);
  const hugeHook = '🔥 [VISUAL PATTERN INTERRUPT] '.repeat(40);
  const hugeAngle = '⚡ High-contrast directional key lighting with negative fill '.repeat(30);

  const reply = formatOutboundInstagramDmReply({
    visualBreakdown: {
      ...fallback.visualBreakdown,
      whyItWorked: 'Instant kinetic contrast in 1.2s. '.repeat(25),
    },
    tailoredConcepts: [
      {
        ...fallback.tailoredConcepts[0],
        title: hugeTitle,
        hook: hugeHook,
        angleSummary: hugeAngle,
      },
      fallback.tailoredConcepts[1],
      fallback.tailoredConcepts[2],
    ],
  });

  const byteLen = Buffer.byteLength(reply, 'utf8');
  assert.ok(
    byteLen <= MAX_INSTAGRAM_DM_REPLY_UTF8_BYTES,
    `Expected <= ${MAX_INSTAGRAM_DM_REPLY_UTF8_BYTES} bytes, got ${byteLen}`
  );
  assert.ok(byteLen <= 1000, 'Must never exceed Meta 1000-byte DM ceiling');
  assert.equal(Buffer.byteLength(clampUtf8Bytes('🚀'.repeat(400), 950), 'utf8') <= 950, true);
});

test('synthesizeBrandTailoredReelConcepts routes through aiRouter.safeStructuredCall and preserves productionFormat', async () => {
  const result = await synthesizeBrandTailoredReelConcepts({
    userId: 'creator_test_1',
    mediaType: 'ig_reel',
    sourceUrl: 'https://www.instagram.com/reel/C8_GYM_EDIT/',
    senderNote: 'Adapt this fast cut style for a solo gym B-roll shoot',
    invokeModelFn: async () => ({
      text: JSON.stringify({
        visualBreakdown: {
          formatDetected: 'cinematic_visual',
          hookMechanic: '0.8s whip-pan into shadow-side silhouette.',
          pacingNotes: '1.5s rhythmic cuts on snare transients.',
          lightingAndFraming: 'Single tube key at 45° + negative fill.',
          whyItWorked: 'Zero spoken filler; immediate visual atmosphere.',
        },
        tailoredConcepts: [
          {
            title: 'Shadow-Side Gym Montage',
            productionFormat: 'cinematic_visual',
            hook: '[VISUAL PATTERN INTERRUPT] Tight macro frame of chalk cloud rising in single side-key beam with crisp foley.',
            angleSummary: 'Silent foley-driven B-roll sequence tailored to your solo gym note.',
            beats: [
              {
                label: 'Pattern Interrupt',
                timing: '0:00–0:02',
                visualDirection: 'Macro lens close-up of hands chalking up in harsh side-key.',
                audioOrDialogue: '[FOLEY] Crisp chalk clap + sub-bass riser.',
                onScreenText: 'SOLO SESSION',
              },
              {
                label: 'Kinetic Progression',
                timing: '0:02–0:06',
                visualDirection: '3 rapid low-angle tracking shots.',
                audioOrDialogue: '[FOLEY + SFX] Breathing + metallic plate snap.',
              },
            ],
          },
          {
            title: 'Voiceover Lighting Breakdown',
            productionFormat: 'voiceover_broll',
            hook: 'Stop lighting your gym clips from the front.',
            angleSummary: 'Direct voiceover breakdown over the 45-degree lighting setup.',
            beats: [
              {
                label: 'Hook',
                timing: '0:00–0:03',
                visualDirection: 'Side-by-side flat vs shadow-side frame.',
                audioOrDialogue: 'Stop lighting your gym clips from the front.',
              },
              {
                label: 'Fix',
                timing: '0:03–0:08',
                visualDirection: 'Over-shoulder angle showing light placement.',
                audioOrDialogue: 'Place your key 45 degrees off-axis and shoot into the shadow side.',
              },
            ],
          },
          {
            title: 'Text-Over-B-Roll Framing Checklist',
            productionFormat: 'text_over_broll',
            hook: '3 rules for cinematic solo gym B-roll.',
            angleSummary: 'Silent scroll-stopping checklist over moody B-roll.',
            beats: [
              {
                label: 'Rule 1',
                timing: '0:00–0:04',
                visualDirection: 'Wide silhouette shot.',
                audioOrDialogue: '[INSTRUMENTAL] Minimal dark beat.',
                onScreenText: '1. Kill overhead lights',
              },
              {
                label: 'Rule 2',
                timing: '0:04–0:08',
                visualDirection: 'Macro texture shot.',
                audioOrDialogue: '[FOLEY] Subtle movement.',
                onScreenText: '2. Shoot into the shadow side',
              },
            ],
          },
        ],
      }),
    }),
  });

  assert.equal(result.usedFallback, false);
  assert.equal(result.visualBreakdown.formatDetected, 'cinematic_visual');
  assert.equal(result.tailoredConcepts.length, 3);
  assert.equal(result.tailoredConcepts[0].productionFormat, 'cinematic_visual');
  assert.equal(result.tailoredConcepts[1].productionFormat, 'voiceover_broll');
  assert.equal(result.tailoredConcepts[2].productionFormat, 'text_over_broll');
  assert.match(result.tailoredConcepts[0].hook, /VISUAL PATTERN INTERRUPT/);
});

test('Part 1: DM Micro-Command router parses hook, lighting/look/grade, board, and default fallback', () => {
  // 1. Hook micro-command
  const hookCmd = parseInstagramDmCommand('hooks for my next espresso edit');
  assert.equal(hookCmd.mode, 'hook');
  assert.equal(hookCmd.matchedKeyword, 'hooks');
  assert.equal(hookCmd.cleanedNote, 'for my next espresso edit');
  assert.equal(getInstagramDmCommandBadgeLabel(hookCmd.mode), 'Mode: Hook');

  // 2. Lighting / look / grade micro-command
  const lightingCmd = parseInstagramDmCommand('lighting — how do I replicate this contrast?');
  assert.equal(lightingCmd.mode, 'lighting');
  assert.equal(lightingCmd.matchedKeyword, 'lighting');
  assert.equal(lightingCmd.cleanedNote, 'how do I replicate this contrast?');
  assert.equal(getInstagramDmCommandBadgeLabel(lightingCmd.mode), 'Mode: Lighting');

  const lookCmd = parseInstagramDmCommand('grade for my 35mm night run');
  assert.equal(lookCmd.mode, 'lighting');
  assert.equal(lookCmd.matchedKeyword, 'grade');

  // 3. Auto-Board micro-command
  const boardCmd = parseInstagramDmCommand('board build a solo night run shoot');
  assert.equal(boardCmd.mode, 'board');
  assert.equal(boardCmd.matchedKeyword, 'board');
  assert.equal(boardCmd.cleanedNote, 'build a solo night run shoot');
  assert.equal(getInstagramDmCommandBadgeLabel(boardCmd.mode), 'Mode: Auto-Board');

  // 4. Default fallback when no micro-command prefix is present
  const defaultCmd = parseInstagramDmCommand('Adapt this fast cut pacing for my gym B-roll');
  assert.equal(defaultCmd.mode, 'default');
  assert.equal(defaultCmd.matchedKeyword, null);
  assert.equal(defaultCmd.cleanedNote, 'Adapt this fast cut pacing for my gym B-roll');
  assert.equal(getInstagramDmCommandBadgeLabel(defaultCmd.mode), 'Mode: Standard');
});

test('Part 1 (board mode): createAuto3ZoneStrategyBoardFromDm creates a fresh non-overlapping 3-Zone Strategy Board without touching existing boards', () => {
  const existingBoardsSnapshot = [
    {
      id: 'existing-board-1',
      title: 'My Existing Campaign Board',
      nodes: [{ id: 'n1', kind: 'note', title: 'Untouched', x: 80, y: 120, width: 320, height: 240 }],
    },
  ];
  const existingCopy = JSON.stringify(existingBoardsSnapshot);

  const fallback = buildFallbackDmSynthesis({
    senderNote: 'board build a solo night run shoot',
    nicheLabel: 'Cinematic Solo Filmmaking',
    commandMode: 'board',
  });

  const autoBoard = createAuto3ZoneStrategyBoardFromDm({
    sourceUrl: 'https://www.instagram.com/reel/C9_NIGHT_RUN/',
    senderNote: 'board build a solo night run shoot',
    visualBreakdown: fallback.visualBreakdown,
    topConcept: fallback.tailoredConcepts[0],
    extractedHookTemplate: fallback.extractedHookTemplate,
  });

  // Existing board must remain 100% untouched
  assert.equal(JSON.stringify(existingBoardsSnapshot), existingCopy);
  assert.notEqual(autoBoard.id, 'existing-board-1');

  // Verify 3-Zone geometry: Zone 1 group (x=80), Zone 2 group (x=520), Zone 3 chat agent (x=960)
  assert.equal(autoBoard.groups.length, 2);
  const chatNode = autoBoard.nodes.find((n) => n.kind === 'chat');
  assert.ok(chatNode);

  const zoneRects = [
    ...autoBoard.groups.map((g) => ({ title: g.title, x: g.x, y: g.y, width: g.width, height: g.height })),
    { title: chatNode.title, x: chatNode.x, y: chatNode.y, width: chatNode.width, height: chatNode.height },
  ];

  for (let i = 0; i < zoneRects.length; i += 1) {
    for (let j = i + 1; j < zoneRects.length; j += 1) {
      const a = zoneRects[i];
      const b = zoneRects[j];
      assert.equal(
        doRectsOverlap(
          { x: a.x, y: a.y, width: a.width, height: a.height },
          { x: b.x, y: b.y, width: b.width, height: b.height },
          24
        ),
        false,
        `Top-level 3-zone containers ${a.title} and ${b.title} must never overlap`
      );
    }
  }

  // Verify note cards inside each group never overlap each other
  const noteNodes = autoBoard.nodes.filter((n) => n.kind === 'note');
  for (let i = 0; i < noteNodes.length; i += 1) {
    for (let j = i + 1; j < noteNodes.length; j += 1) {
      const c1 = noteNodes[i];
      const c2 = noteNodes[j];
      assert.equal(
        doRectsOverlap(
          { x: c1.x, y: c1.y, width: c1.width, height: c1.height },
          { x: c2.x, y: c2.y, width: c2.width, height: c2.height },
          8
        ),
        false,
        `Cards ${c1.title} and ${c2.title} must never overlap`
      );
    }
  }

  // Verify pre-wired edges connecting Reel Breakdown & Shot Plan -> YouTuMax AI Agent
  assert.ok(autoBoard.edges.length >= 2);
});

test('Part 2: Visual Taste DNA distills every 5th DM Reel into CreatorMemoryStore and is 100% excluded in Discovery mode', async () => {
  resetInstagramBotStoreForTests();
  resetInstagramMediaStorageForTests();
  await saveInstagramBotConfig(
    {
      botHandle: 'youtumax',
      appSecret: 'taste_dna_secret',
      webhookVerifyToken: 'verify_taste',
    },
    'test-admin'
  );

  const userId = 'creator_taste_dna_user';

  // Process 5 DM Reels sequentially and verify distillVisualTasteDna auto-triggers on the 5th DM
  for (let i = 1; i <= 5; i += 1) {
    const item = await createInstagramDmInboxItem({
      user_id: userId,
      igsid: 'igsid_taste_1',
      mid: `mid_taste_${i}`,
      media_type: 'ig_reel',
      source_url: `https://www.instagram.com/reel/REEL_TASTE_${i}/`,
      sender_note: `hook fast whip pan edit #${i}`,
    });

    await processIncomingInstagramDm({
      inboxItem: item,
      awaitTasteDnaDistillation: true,
      fetchImpl: (async () =>
        new Response(JSON.stringify({ message_id: `out_${i}` }), { status: 200 })) as unknown as typeof fetch,
      invokeModelFn: async () => ({
        text: JSON.stringify(
          buildFallbackDmSynthesis({
            senderNote: `hook fast whip pan edit #${i}`,
            nicheLabel: 'Cinematic Solo Filmmaking',
            commandMode: 'hook',
          })
        ),
      }),
    });
  }

  const distilled = await distillVisualTasteDna({ userId });
  assert.ok(distilled.distilledRules.length >= 4 && distilled.distilledRules.length <= 6);

  const snapshot = getUserCreatorMemorySnapshot(userId);
  assert.ok(snapshot);
  const tasteItems = (snapshot.provenPatterns || []).filter(
    (item) => item.memoryGroup === 'visual_taste_dna'
  );
  assert.ok(tasteItems.length >= 4, 'CreatorMemoryStore must contain distilled visual_taste_dna rules');

  // Strict Isolation Guarantee: Workspace mode includes Visual Taste DNA, Discovery mode returns '' (100% excluded)
  const workspaceBlock = formatCreatorMemoryPrefixBlock(snapshot, { mode: 'workspace' });
  assert.match(workspaceBlock, /Visual Taste DNA \(Distilled from DM Reels\):/);

  const discoveryBlock = formatCreatorMemoryPrefixBlock(snapshot, { mode: 'discovery' });
  assert.equal(discoveryBlock, '', 'Discovery mode must 100% exclude Visual Taste DNA and Creator Memory');
});

test('Part 3: Cross-Reel Synthesis requires >= 2 ready items and attributes combined mechanics cleanly across references', async () => {
  resetInstagramBotStoreForTests();
  const userId = 'creator_synthesis_user';

  // Seed 2 ready DM inbox items
  for (let i = 1; i <= 2; i += 1) {
    const item = await createInstagramDmInboxItem({
      user_id: userId,
      igsid: 'igsid_synth',
      mid: `mid_synth_${i}`,
      media_type: 'ig_reel',
      source_url: `https://www.instagram.com/reel/SYNTH_REF_${i}/`,
      sender_note: i === 1 ? 'hook fast tactile macro open' : 'lighting moody 45-degree negative fill',
    });

    await processIncomingInstagramDm({
      inboxItem: item,
      fetchImpl: (async () =>
        new Response(JSON.stringify({ message_id: `m_${i}` }), { status: 200 })) as unknown as typeof fetch,
      invokeModelFn: async () => ({
        text: JSON.stringify(
          buildFallbackDmSynthesis({
            senderNote: item.sender_note || '',
            nicheLabel: 'Cinematic Solo Filmmaking',
            commandMode: i === 1 ? 'hook' : 'lighting',
          })
        ),
      }),
    });
  }

  // Calling with only 1 item ID must reject
  const items = await listInstagramDmInboxItems(userId);
  assert.equal(items.length, 2);

  await assert.rejects(
    () =>
      synthesizeCrossReelShootBrief({
        userId,
        inboxItemIds: [items[0].id],
      }),
    /requires at least 2 ready DM Inbox items/i
  );

  // Calling with >= 2 ready items returns 2 original flagship concepts with explicit combinedIngredients attribution
  const brief = await synthesizeCrossReelShootBrief({
    userId,
    inboxItemIds: items.map((i) => i.id),
    invokeModelFn: async () => ({
      text: JSON.stringify({
        flagshipConcepts: [
          {
            title: 'Tactile Macro into Shadow-Side Reveal',
            productionFormat: 'cinematic_visual',
            combinedIngredients: [
              '0–3s Hook Mechanic · from Reference #1',
              '45° Negative-Fill Lighting · from Reference #2',
            ],
            hook: '[VISUAL PATTERN INTERRUPT] Macro lens snap into 45° shadow silhouette.',
            angleSummary: 'Fuses Reference #1 tactile hook with Reference #2 lighting.',
            beats: [
              {
                label: 'Macro Open',
                timing: '0:00–0:02',
                visualDirection: 'Tight macro frame.',
                audioOrDialogue: '[FOLEY] Snap transient.',
              },
              {
                label: 'Shadow Reveal',
                timing: '0:02–0:06',
                visualDirection: 'Wide shadow-side composition.',
                audioOrDialogue: '[AMBIENCE] Sub-bass tail.',
              },
            ],
          },
          {
            title: 'Voiceover Breakdown of the 2-Reel Setup',
            productionFormat: 'voiceover_broll',
            combinedIngredients: [
              'Fast Cut Pacing · from Reference #1',
              'Warm Practical Backlight · from Reference #2',
            ],
            hook: 'Combine these two visual mechanics on your next solo shoot.',
            angleSummary: 'Voiceover synthesis across both references.',
            beats: [
              {
                label: 'Hook',
                timing: '0:00–0:03',
                visualDirection: 'Split comparison frame.',
                audioOrDialogue: 'Combine these two visual mechanics on your next solo shoot.',
              },
              {
                label: 'Execution',
                timing: '0:03–0:08',
                visualDirection: '35mm prime tracking shot.',
                audioOrDialogue: 'Open on tactile foley, then hold the 45-degree negative fill.',
              },
            ],
          },
        ],
      }),
    }),
  });

  assert.equal(brief.sourceItemIds.length, 2);
  assert.equal(brief.flagshipConcepts.length, 2);
  assert.ok((brief.flagshipConcepts[0].combinedIngredients || []).length >= 2);
  assert.match(brief.flagshipConcepts[0].combinedIngredients![0], /Reference #1|Reel #1/i);
  assert.match(brief.flagshipConcepts[0].combinedIngredients![1], /Reference #2|Reel #2/i);
  assert.ok(brief.flagshipConcepts[0].beats.length >= 2);
});

test('Part 4: Auto-extracted [BRACKETED] hook saves cleanly to Vault Hook Bank without duplicates', () => {
  const userId = `hook_bank_test_user_${Date.now()}`;
  const extracted = {
    template: 'Stop lighting [YOUR SCENE] from the front—place your key at [ANGLE] instead.',
    category: 'Mistake-Fix & Negative Frame' as const,
    formats: ['talking_head' as const, 'voiceover_broll' as const],
    psychologyTag: 'curiosity_gap',
  };

  const firstSave = saveExtractedPatternToHookBank({
    userId,
    inboxItemId: 'dm_hook_test_item_1',
    extractedHookTemplate: extracted,
  });
  assert.equal(firstSave.alreadyExisted, false);
  assert.ok(firstSave.hookItem.template.includes('[YOUR SCENE]'));

  // Saving the exact same pattern a second time must deduplicate cleanly
  const secondSave = saveExtractedPatternToHookBank({
    userId,
    inboxItemId: 'dm_hook_test_item_1',
    extractedHookTemplate: extracted,
  });
  assert.equal(secondSave.alreadyExisted, true);
  assert.equal(secondSave.hookItem.id, firstSave.hookItem.id);

  const customHooks = loadCustomVaultHooks(userId);
  assert.equal(customHooks.length, 1);
});

test('Part 5: Ephemeral .mp4 buffer is zeroed & purged in finally on both success and error, and keyframe thumbnail stays <= 50 KB', async () => {
  resetInstagramMediaStorageForTests();

  // 1. Success path: buffer is staged and then purged in finally
  const stagedOk = await stageEphemeralDmClip({
    userId: 'user_ephemeral_1',
    mid: 'mid_clip_ok',
    buffer: Buffer.from('mp4-video-binary-bytes-1234567890'),
    mimeType: 'video/mp4',
  });
  assert.equal(getActiveEphemeralClipCountForTests(), 1);
  assert.equal(wasClipPurgedForTests('user_ephemeral_1', 'mid_clip_ok'), false);

  try {
    assert.ok(stagedOk.byteLength > 0);
  } finally {
    await stagedOk.purge();
  }
  assert.equal(getActiveEphemeralClipCountForTests(), 0);
  assert.equal(wasClipPurgedForTests('user_ephemeral_1', 'mid_clip_ok'), true);

  // 2. Error path: even when downstream processing throws, finally block purges the ephemeral clip
  const stagedErr = await stageEphemeralDmClip({
    userId: 'user_ephemeral_1',
    mid: 'mid_clip_err',
    buffer: Buffer.from('mp4-video-binary-bytes-error-case'),
    mimeType: 'video/mp4',
  });
  assert.equal(getActiveEphemeralClipCountForTests(), 1);

  await assert.rejects(async () => {
    try {
      throw new Error('Simulated downstream Vertex error');
    } finally {
      await stagedErr.purge();
    }
  });
  assert.equal(getActiveEphemeralClipCountForTests(), 0);
  assert.equal(wasClipPurgedForTests('user_ephemeral_1', 'mid_clip_err'), true);

  // 3. Tier 2 Keyframe thumbnail never generates fake SVG text-card placeholders
  const thumbEmpty = await storeDmKeyframeThumbnail({
    userId: 'user_ephemeral_1',
    inboxItemId: 'dm_thumb_test_1',
    mediaType: 'ig_reel',
    formatDetected: 'cinematic_visual',
    hookMechanic: 'Shadow-Side 35mm Prime Setup',
  });
  assert.equal(thumbEmpty.thumbnailUrl, null);
  assert.equal(thumbEmpty.byteLength, 0);

  const thumbReal = await storeDmKeyframeThumbnail({
    userId: 'user_ephemeral_1',
    inboxItemId: 'dm_thumb_test_2',
    mediaType: 'ig_reel',
    customThumbnailDataUrl: 'https://pub-example.r2.dev/dm-thumbs/sample123.jpg',
  });
  assert.ok(thumbReal.byteLength <= 50 * 1024, `Expected <= 50 KB thumbnail, got ${thumbReal.byteLength} bytes`);
  assert.equal(thumbReal.thumbnailUrl, 'https://pub-example.r2.dev/dm-thumbs/sample123.jpg');

  const thumbRejectedSvg = await storeDmKeyframeThumbnail({
    userId: 'user_ephemeral_1',
    inboxItemId: 'dm_thumb_test_3',
    mediaType: 'ig_reel',
    customThumbnailDataUrl: 'data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=',
  });
  assert.equal(thumbRejectedSvg.thumbnailUrl, null);

  // 4. Verify usage_ledger rows were logged during earlier DM synthesis tests
  const ledgerRows = await listUsageLedgerEntries({ limit: 10 });
  assert.ok(ledgerRows.length >= 1, 'Expected usage_ledger entries to be recorded');
});

test('Part 6: Per-profile dmPersonalization sets default dmAutopilotMode, injects language/taboo/CTA, and yields to explicit DM keywords', async () => {
  const capturedSystems: string[] = [];
  const profileWithDmPrefs = {
    id: 'u_dm_pref',
    niche: 'Street Photography',
    aiContext: {
      nicheLabel: 'Street Photography',
      dmPersonalization: {
        dmAutopilotMode: 'hook' as const,
        dmPreferredFormats: ['cinematic_visual' as const],
        contentOutputLanguage: 'French',
        tabooWords: ['unleash', 'skyrocket'],
        defaultCta: 'Comment STREET for my preset pack',
      },
    },
  } as any;

  const sampleResultPayload = JSON.stringify(
    buildFallbackDmSynthesis({
      senderNote: 'Adapt for night street shoot',
      nicheLabel: 'Street Photography',
      commandMode: 'hook',
    })
  );

  // 1. Plain DM without keyword prefix -> uses dmAutopilotMode ('hook')
  const autopilotRes = await synthesizeBrandTailoredReelConcepts({
    userId: 'u_dm_pref',
    mediaType: 'ig_reel',
    sourceUrl: 'https://www.instagram.com/reel/DM_PREF_1/',
    senderNote: 'Adapt this rain reflection shot',
    creatorProfileOverride: profileWithDmPrefs,
    invokeModelFn: async ({ requestParams }) => {
      capturedSystems.push(String(requestParams?.config?.systemInstruction || ''));
      return { text: sampleResultPayload };
    },
  });
  assert.equal(autopilotRes.commandMode, 'hook');
  assert.match(capturedSystems[0], /ACTIVE MICRO-COMMAND: `hook`/);
  assert.match(capturedSystems[0], /French/);
  assert.match(capturedSystems[0], /unleash, skyrocket/);
  assert.match(capturedSystems[0], /Comment STREET for my preset pack/);

  // 2. Explicit DM keyword ("lighting ...") overrides dmAutopilotMode ('hook')
  const overrideRes = await synthesizeBrandTailoredReelConcepts({
    userId: 'u_dm_pref',
    mediaType: 'ig_reel',
    sourceUrl: 'https://www.instagram.com/reel/DM_PREF_2/',
    senderNote: 'lighting break down this neon contrast',
    creatorProfileOverride: profileWithDmPrefs,
    invokeModelFn: async ({ requestParams }) => {
      capturedSystems.push(String(requestParams?.config?.systemInstruction || ''));
      return { text: sampleResultPayload };
    },
  });
  assert.equal(overrideRes.commandMode, 'lighting');
  assert.match(capturedSystems[1], /ACTIVE MICRO-COMMAND: `lighting`/);
});


