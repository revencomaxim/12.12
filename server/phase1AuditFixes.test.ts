import test from 'node:test';
import assert from 'node:assert/strict';
import express, { type NextFunction, type Response } from 'express';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { AuthRequest } from '../src/middleware/auth.ts';
import {
  createBoardItemsRouter,
  type StrategyBoardItemDbRow,
  type StrategyBoardItemRow,
} from '../src/routes/boardItemsRoutes.ts';
import { createImageNotesRouter } from './imageNotesService.ts';
import { createUserNicheLearningRouter } from './nicheLearner.ts';
import {
  resolveTaskTierAndCascade,
  TIER_1_HEAVY_MODEL,
  TIER_2_CREATIVE_MODEL,
} from '../src/services/aiRouter.ts';
import {
  applyStrictRadarFilters,
  isDomainMismatchForClusters,
} from '../src/services/radar/radarFeedRanker.ts';
import { extractReelTasteFeatures } from '../src/services/radar/radarTasteService.ts';
import {
  DEFAULT_SUB_TABS,
  SECTION_SUB_TABS,
} from '../src/components/layout/workspaceNavigation.ts';
import type { RadarScoutReelRow } from '../src/services/radar/radarScoutWorker.ts';

async function withServer(
  setup: (app: express.Express) => void,
  run: (baseUrl: string) => Promise<void>
) {
  const app = express();
  app.use(express.json());
  setup(app);
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const { port } = server.address() as AddressInfo;
  try {
    await run(`http://127.0.0.1:${port}`);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}

test('1. Strategy Board writes exact live Supabase columns (ref_shortcode, profile_id, payload) and NEVER fakes 201 on DB error', async () => {
  const insertedRows: Record<string, unknown>[] = [];
  let forceInsertError: { message: string; code: string } | null = null;

  const mockSupabase = {
    from(table: string) {
      assert.equal(table, 'strategy_board_items');
      return {
        insert(row: Record<string, unknown>) {
          return {
            select() {
              return {
                async single() {
                  if (forceInsertError) {
                    return { data: null, error: forceInsertError };
                  }
                  insertedRows.push(row);
                  return { data: row, error: null };
                },
              };
            },
          };
        },
      };
    },
  } as unknown as SupabaseClient;

  const guestAuth = (req: AuthRequest, _res: Response, next: NextFunction) => {
    req.verifiedActor = {
      kind: 'guest',
      id: 'guest-test-user',
      isAdmin: false,
    };
    next();
  };

  await withServer(
    (app) => {
      app.use(
        createBoardItemsRouter({
          getSupabase: () => mockSupabase,
          authMiddleware: guestAuth as never,
          nowIso: () => '2026-12-16T12:00:00.000Z',
        })
      );
    },
    async (baseUrl) => {
      const res = await fetch(`${baseUrl}/api/board/items`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          item_type: 'reel',
          title: 'Hook Analysis Card',
          body: 'Opening visual contrast',
          ref_id: 'ABC987',
          position_x: 220,
          position_y: 145,
          profile_id: 'profile-fitness',
          is_selected: true,
        }),
      });
      assert.equal(res.status, 201);
      const json = (await res.json()) as { item: StrategyBoardItemRow; storage: string };
      assert.equal(json.storage, 'supabase');
      assert.equal(insertedRows.length, 1);

      const dbRow = insertedRows[0] as unknown as StrategyBoardItemDbRow & Record<string, unknown>;
      // Verify ONLY valid live columns are written (no non-existent ref_id, body, or is_selected columns)
      assert.equal('ref_id' in dbRow, false);
      assert.equal('body' in dbRow, false);
      assert.equal('is_selected' in dbRow, false);
      assert.equal(dbRow.ref_shortcode, 'ABC987');
      assert.equal(dbRow.profile_id, 'profile-fitness');
      assert.equal(dbRow.pos_x, 220);
      assert.equal(dbRow.pos_y, 145);
      assert.equal((dbRow.payload as Record<string, unknown>).body, 'Opening visual contrast');
      assert.equal((dbRow.payload as Record<string, unknown>).is_selected, true);

      // Client compatibility fields projected on response
      assert.equal(json.item.ref_shortcode, 'ABC987');
      assert.equal(json.item.ref_id, 'ABC987');
      assert.equal(json.item.position_x, 220);
      assert.equal(json.item.position_y, 145);
      assert.equal(json.item.body, 'Opening visual contrast');
      assert.equal(json.item.is_selected, true);

      // On real DB failure, must return real 500 error instead of fake 201 local-fallback
      forceInsertError = { message: 'violates constraint', code: '23514' };
      const errRes = await fetch(`${baseUrl}/api/board/items`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ item_type: 'note', title: 'Should Fail' }),
      });
      assert.equal(errRes.status, 500);
      const errJson = (await errRes.json()) as { code: string; storage?: string };
      assert.equal(errJson.code, 'BOARD_DB_ERROR');
      assert.equal(errJson.storage, undefined);
    }
  );
});

test('2. Image Notes accepts guest verifiedActor.id without returning 401', async () => {
  let capturedUserId = '';
  const mockRepo = {
    async listByUserAndProfile(params: { userId: string }) {
      capturedUserId = params.userId;
      return [];
    },
    async getByIdForUser() {
      return null;
    },
    async insertNote() {
      throw new Error('not used');
    },
    async updateTextForUser() {
      return null;
    },
    async deleteForUser() {
      return null;
    },
  };

  await withServer(
    (app) => {
      app.use((req, _res, next) => {
        (req as AuthRequest).verifiedActor = {
          kind: 'guest',
          id: 'guest-actor-42',
          isAdmin: false,
        };
        next();
      });
      app.use('/api/image-notes', createImageNotesRouter({ repo: mockRepo as never }));
    },
    async (baseUrl) => {
      const res = await fetch(`${baseUrl}/api/image-notes?profileId=default`, {
        headers: { 'Content-Type': 'application/json' },
      });
      // Guest has req.verifiedActor.id (no .uid) and should get 200, NOT 401
      assert.equal(res.status, 200);
      assert.equal(capturedUserId, 'guest-actor-42');
      const json = (await res.json()) as { ok: boolean; notes: unknown[] };
      assert.equal(json.ok, true);
      assert.deepEqual(json.notes, []);
    }
  );
});

test('3. User niche-learning GET /status and /jobs return clean 200 JSON for guest sessions', async () => {
  await withServer(
    (app) => {
      app.use((req, _res, next) => {
        (req as AuthRequest).verifiedActor = {
          kind: 'guest',
          id: 'guest-niche-1',
          isAdmin: false,
        };
        next();
      });
      app.use('/api/niche-learning', createUserNicheLearningRouter(null));
    },
    async (baseUrl) => {
      const statusRes = await fetch(`${baseUrl}/api/niche-learning/status`);
      assert.equal(statusRes.status, 200);
      const statusJson = (await statusRes.json()) as {
        ok: boolean;
        status: string;
        jobs: unknown[];
      };
      assert.equal(statusJson.ok, true);
      assert.equal(statusJson.status, 'idle');
      assert.deepEqual(statusJson.jobs, []);

      const jobsRes = await fetch(`${baseUrl}/api/niche-learning/jobs`);
      assert.equal(jobsRes.status, 200);
      const jobsJson = (await jobsRes.json()) as { ok: boolean; jobs: unknown[] };
      assert.equal(jobsJson.ok, true);
      assert.deepEqual(jobsJson.jobs, []);
    }
  );
});

test('4. Hook Bank fast routing uses gemini-3.8-flash with low thinking even under vertex_power', () => {
  const powerRoute = resolveTaskTierAndCascade('hook-rank', {
    provider: 'vertex_ai',
    routingProfile: 'vertex_power',
    vertexPowerMode: true,
    reasoningOverride: 'low',
  });
  assert.equal(powerRoute.primaryModel, TIER_2_CREATIVE_MODEL);
  assert.equal(powerRoute.primaryThinking, 'low');
  assert.equal(powerRoute.cascade[0].model, TIER_2_CREATIVE_MODEL);
  assert.equal(powerRoute.cascade[1].model, TIER_1_HEAVY_MODEL);
});

test('5. Fitness homonym domain guard blocks nail-tech lifting reels while preserving genuine gym lifting reels', () => {
  const nailLiftingReel = {
    shortcode: 'NAIL_LIFT_1',
    creator_handle: 'glamnailtech',
    title: 'How to stop gel lifting on acrylic nails in 3 steps',
    caption: 'Proper cuticle nail prep prevents builder gel lifting for 4 weeks #nailtech #biab #lifting',
    views: 95_000,
    niche_tags: ['lifting', 'nails', 'fitness'],
    niche_clusters: ['fitness'],
  } as unknown as RadarScoutReelRow;

  const gymLiftingReel = {
    shortcode: 'GYM_LIFT_1',
    creator_handle: 'coachbarbell',
    title: 'Fix your deadlift setup before lifting heavy',
    caption: '3 barbell cues to add 40lbs to your gym workout PR #gym #strength #weightlifting',
    views: 95_000,
    niche_tags: ['lifting', 'gym', 'fitness'],
    niche_clusters: ['fitness'],
  } as unknown as RadarScoutReelRow;

  assert.equal(isDomainMismatchForClusters(nailLiftingReel, ['fitness', 'strength training']), true);
  assert.equal(isDomainMismatchForClusters(gymLiftingReel, ['fitness', 'strength training']), false);

  // If user actually targets nails/beauty, nail reel is allowed!
  assert.equal(isDomainMismatchForClusters(nailLiftingReel, ['nail tech', 'beauty']), false);

  const filtered = applyStrictRadarFilters([nailLiftingReel, gymLiftingReel], {
    targetClusters: ['fitness'],
    minViews: 25_000,
  });
  assert.deepEqual(
    filtered.map((r) => r.shortcode),
    ['GYM_LIFT_1']
  );

  // Taste feature extractor strips 'lifting' and 'fitness' from nail-tech reels so taste vectors stay clean
  const nailFeatures = extractReelTasteFeatures(nailLiftingReel);
  assert.equal(nailFeatures.keywords.includes('lifting'), false);
  assert.equal(nailFeatures.clusters.includes('fitness'), false);
});

test('6. Studio navigation defaults to Script Studio and renames Strategy Board cleanly', () => {
  assert.equal(DEFAULT_SUB_TABS.studio, 'scripts');
  const boardTab = SECTION_SUB_TABS.studio.find((t) => t.id === 'ai-agent');
  assert.ok(boardTab);
  assert.equal(boardTab.label, 'Strategy Board');
});
