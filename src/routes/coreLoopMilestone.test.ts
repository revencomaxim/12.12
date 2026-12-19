import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import express from 'express';
import { createScriptFidelityRouter, detectAiClichesInText } from './scriptFidelityRoutes.ts';
import { isDomainMismatchForClusters } from '../services/radar/radarDomainGuard.ts';
import {
  ADVANCED_ONLY_FOUR_HANDS_TOOL_NAMES,
  CORE_LOOP_FOUR_HANDS_TOOL_NAMES,
  FOUR_HANDS_TOOL_DECLARATIONS,
  getFourHandsToolDeclarations,
} from '../services/brain/fourHandsRegistry.ts';

async function withServer(
  router: express.Router,
  fn: (baseUrl: string) => Promise<void>
): Promise<void> {
  const app = express();
  app.use(express.json());
  app.use(router);
  const server = await new Promise<import('node:http').Server>((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  try {
    const addr = server.address();
    assert.ok(addr && typeof addr === 'object');
    await fn(`http://127.0.0.1:${addr.port}`);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}

test('1. Radar Domain Guard rejects nail/lash lift homonyms, crypto/forex signals, and dropship spam on unrelated niches', () => {
  assert.equal(
    isDomainMismatchForClusters(
      {
        title: 'How to stop gel lifting in 3 steps at the gym',
        caption: 'Proper cuticle prep stops acrylic lifting every time',
        creator_handle: 'glow_nails_co',
      },
      ['fitness-performance']
    ),
    true
  );

  assert.equal(
    isDomainMismatchForClusters(
      {
        title: 'VIP Forex Signals +180 pips on XAUUSD today',
        caption: 'Join my telegram signals for prop firm payout',
        creator_handle: 'fx_alpha_desk',
      },
      ['founder-storytelling', 'solo-filmmaking']
    ),
    true
  );

  assert.equal(
    isDomainMismatchForClusters(
      {
        title: 'Copy paste dropship winning product alert for TikTok Shop',
        caption: 'Faceless cashcow autopilot',
        creator_handle: 'ecom_hacks_99',
      },
      ['solo-filmmaking']
    ),
    true
  );

  // Legitimate fitness reel must still pass cleanly
  assert.equal(
    isDomainMismatchForClusters(
      {
        title: 'Why your deadlift lockout stalls above the knee',
        caption: '3 barbell cues for hypertrophy and posterior chain strength',
        creator_handle: 'coach_strength_lab',
      },
      ['fitness-performance']
    ),
    false
  );
});

test('2. Voice DNA Fidelity Pass route validates input, detects AI cliches, and returns clean beat diff', async () => {
  assert.deepEqual(
    detectAiClichesInText("Let's dive in! This camera trick is a total game-changer."),
    ["let's dive in", 'game-changer']
  );

  const router = createScriptFidelityRouter({
    generateStructuredJson: async () => ({
      summary: 'Stripped corporate intro fluff and sharpened spoken contractions.',
      voiceScoreBefore: 58,
      voiceScoreAfter: 92,
      clichesRemoved: ["let's dive in", 'game-changer'],
      beatRewrites: [
        {
          beatId: 'b1',
          section: 'Hook',
          after: 'Stop touching your ISO before you fix this one key light mistake.',
          reason: 'Removed robotic opener and tightened rhythm.',
        },
        {
          beatId: 'b2',
          section: 'Body',
          // Identical to input — must be filtered out as a no-op
          after: 'Move the softbox two feet closer to your subject.',
          reason: 'Already clean.',
        },
      ],
    }),
    formatErrorMessage: (err) => ({
      status: 500,
      message: err instanceof Error ? err.message : 'Unknown error',
    }),
  });

  await withServer(router, async (baseUrl) => {
    const badRes = await fetch(`${baseUrl}/api/scripts/voice-fidelity-pass`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ script: { title: 'Empty', timeline: [] } }),
    });
    assert.equal(badRes.status, 400);

    const okRes = await fetch(`${baseUrl}/api/scripts/voice-fidelity-pass`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        script: {
          title: 'Key Light Fix',
          productionFormat: 'talking_head',
          timeline: [
            {
              id: 'b1',
              section: 'Hook',
              timeSegment: '0-3s',
              spokenScript: "In today's video, let's dive in to a game-changer lighting tip.",
            },
            {
              id: 'b2',
              section: 'Body',
              timeSegment: '3-12s',
              spokenScript: 'Move the softbox two feet closer to your subject.',
            },
          ],
        },
      }),
    });
    assert.equal(okRes.status, 200);
    const data = (await okRes.json()) as {
      voiceScoreBefore: number;
      voiceScoreAfter: number;
      clichesRemoved: string[];
      beatRewrites: Array<{ beatId: string; before: string; after: string }>;
    };
    assert.equal(data.voiceScoreBefore, 58);
    assert.equal(data.voiceScoreAfter, 92);
    assert.ok(data.clichesRemoved.includes("let's dive in"));
    assert.equal(data.beatRewrites.length, 1);
    assert.equal(data.beatRewrites[0].beatId, 'b1');
    assert.equal(
      data.beatRewrites[0].after,
      'Stop touching your ISO before you fix this one key light mistake.'
    );
  });
});

test('3. Four-Hands AI Agent tool declarations scope cleanly between Core Loop, Advanced Studios, and Discovery mode', () => {
  const allTools = getFourHandsToolDeclarations({ advancedMode: true });
  assert.equal(allTools.length, FOUR_HANDS_TOOL_DECLARATIONS.length);
  assert.equal(allTools.length, 16);

  const coreTools = getFourHandsToolDeclarations({ advancedMode: false });
  assert.equal(coreTools.length, CORE_LOOP_FOUR_HANDS_TOOL_NAMES.length);
  assert.equal(coreTools.length, 13);
  const coreNames = new Set(coreTools.map((t) => String(t.name)));
  for (const advName of ADVANCED_ONLY_FOUR_HANDS_TOOL_NAMES) {
    assert.equal(coreNames.has(advName), false, `Core Loop should exclude ${advName}`);
  }
  assert.ok(coreNames.has('radar_search_and_filter'));
  assert.ok(coreNames.has('vault_manage'));
  assert.ok(coreNames.has('studio_workspace_manage'));
  assert.ok(coreNames.has('timeline_manage'));
  assert.ok(coreNames.has('niche_and_onboarding_engine'));

  const discoveryTools = getFourHandsToolDeclarations({
    advancedMode: false,
    isDiscoveryMode: true,
  });
  assert.equal(discoveryTools.length, 5);
});

test('4. Canonical Supabase SQL schema migration defines all 24 runtime tables with RLS enabled', () => {
  const sqlPath = path.resolve(
    process.cwd(),
    'supabase/migrations/0001_youtumax_core_schema.sql'
  );
  const sql = fs.readFileSync(sqlPath, 'utf8');
  const requiredTables = [
    'global_creators',
    'global_reels',
    'global_audio_tracks',
    'user_vault_reels',
    'user_saved_audio',
    'user_tracked_channels',
    'user_seen_videos',
    'user_reel_impressions',
    'user_radar_profiles',
    'user_radar_feedback',
    'user_radar_taste',
    'niche_sync_log',
    'niche_learning_jobs',
    'niche_learning_items',
    'viral_patterns',
    'user_niche_playbooks',
    'sfx_library',
    'user_image_notes',
    'strategy_board_items',
    'timeline_items',
    'agent_threads',
    'agent_messages',
    'agent_action_ledger',
    'agent_episodic_memories',
  ];
  for (const table of requiredTables) {
    assert.match(
      sql,
      new RegExp(`CREATE TABLE IF NOT EXISTS public\\.${table}\\b`),
      `Missing table definition for ${table}`
    );
  }
  assert.match(sql, /ALTER TABLE public\.user_vault_reels ENABLE ROW LEVEL SECURITY;/);
  assert.match(sql, /ALTER TABLE public\.strategy_board_items ENABLE ROW LEVEL SECURITY;/);
  assert.match(sql, /ALTER TABLE public\.timeline_items ENABLE ROW LEVEL SECURITY;/);
});
