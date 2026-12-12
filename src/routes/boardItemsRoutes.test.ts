import test from 'node:test';
import assert from 'node:assert/strict';
import express, { type NextFunction, type Response } from 'express';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { AuthRequest } from '../middleware/auth.ts';
import {
  createBoardItemsRouter,
  type StrategyBoardItemRow,
} from './boardItemsRoutes.ts';

function createInMemoryBoardSupabaseStub() {
  const rows = new Map<string, StrategyBoardItemRow>();

  const makeQuery = (initialOp: 'select' | 'insert' | 'update' | 'delete', writeData?: unknown) => {
    const filters: Array<{ col: string; val: unknown }> = [];
    let orderCol: string | null = null;
    let orderAsc = true;
    let wantSingle = false;
    let wantMaybeSingle = false;

    const applyFilters = (list: StrategyBoardItemRow[]) =>
      list.filter((row) =>
        filters.every((f) => (row as unknown as Record<string, unknown>)[f.col] === f.val)
      );

    const exec = async (): Promise<{ data: unknown; error: null | { message: string } }> => {
      if (initialOp === 'insert') {
        const item = { ...(writeData as StrategyBoardItemRow) };
        rows.set(item.id, item);
        return { data: item, error: null };
      }
      if (initialOp === 'update') {
        const matches = applyFilters(Array.from(rows.values()));
        if (matches.length === 0) {
          return { data: wantMaybeSingle ? null : [], error: null };
        }
        const updated = matches.map((m) => {
          const next = { ...m, ...(writeData as Partial<StrategyBoardItemRow>) };
          rows.set(next.id, next);
          return next;
        });
        return { data: wantSingle || wantMaybeSingle ? updated[0] : updated, error: null };
      }
      if (initialOp === 'delete') {
        const matches = applyFilters(Array.from(rows.values()));
        for (const m of matches) {
          rows.delete(m.id);
        }
        if (wantMaybeSingle) {
          return { data: matches[0] ? { id: matches[0].id } : null, error: null };
        }
        return { data: matches.map((m) => ({ id: m.id })), error: null };
      }

      let res = applyFilters(Array.from(rows.values()));
      if (orderCol) {
        res = [...res].sort((a, b) => {
          const av = String((a as unknown as Record<string, unknown>)[orderCol!] || '');
          const bv = String((b as unknown as Record<string, unknown>)[orderCol!] || '');
          return orderAsc ? av.localeCompare(bv) : bv.localeCompare(av);
        });
      }
      if (wantSingle || wantMaybeSingle) {
        return { data: res[0] ?? null, error: null };
      }
      return { data: res, error: null };
    };

    const builder: Record<string, unknown> = {
      eq(col: string, val: unknown) {
        filters.push({ col, val });
        return builder;
      },
      order(col: string, opts?: { ascending?: boolean }) {
        orderCol = col;
        orderAsc = opts?.ascending !== false;
        return builder;
      },
      select() {
        return builder;
      },
      single() {
        wantSingle = true;
        return exec();
      },
      maybeSingle() {
        wantMaybeSingle = true;
        return exec();
      },
      then(onFulfilled: (v: unknown) => unknown, onRejected?: (e: unknown) => unknown) {
        return exec().then(onFulfilled, onRejected);
      },
    };
    return builder;
  };

  return {
    rows,
    client: {
      from(table: string) {
        if (table !== 'strategy_board_items') {
          throw new Error(`Unexpected table ${table}`);
        }
        return {
          select: () => makeQuery('select'),
          insert: (payload: StrategyBoardItemRow) => makeQuery('insert', payload),
          update: (payload: Partial<StrategyBoardItemRow>) => makeQuery('update', payload),
          delete: () => makeQuery('delete'),
        };
      },
    } as unknown as SupabaseClient,
  };
}

async function withBoardTestServer(
  run: (baseUrl: string, stub: ReturnType<typeof createInMemoryBoardSupabaseStub>) => Promise<void>
) {
  const stub = createInMemoryBoardSupabaseStub();
  const app = express();
  app.use(express.json());

  const fakeAuth = (req: AuthRequest, res: Response, next: NextFunction) => {
    const actorHeader = req.headers['x-test-user'];
    if (!actorHeader || typeof actorHeader !== 'string') {
      res.status(401).json({ error: 'Unauthorized' });
      return;
    }
    req.verifiedActor = {
      kind: 'supabase',
      id: actorHeader,
      uid: actorHeader,
      isAdmin: false,
    };
    next();
  };

  app.use(
    createBoardItemsRouter({
      getSupabase: () => stub.client,
      authMiddleware: fakeAuth as never,
      nowIso: () => '2026-12-10T10:00:00.000Z',
    })
  );

  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const { port } = server.address() as AddressInfo;
  try {
    await run(`http://127.0.0.1:${port}`, stub);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}

test('boardItemsRoutes: CRUD scoped by verified user and boardId', async () => {
  await withBoardTestServer(async (baseUrl) => {
    // Unauthenticated request rejected
    const unauthRes = await fetch(`${baseUrl}/api/board/items`);
    assert.equal(unauthRes.status, 401);

    // Create item for user-alpha on board-1
    const createRes = await fetch(`${baseUrl}/api/board/items`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-test-user': 'user-alpha',
      },
      body: JSON.stringify({
        board_id: 'board-1',
        item_type: 'reel',
        ref_id: 'ABC123',
        title: 'Why Cheap Lights Look Like Cinema',
        body: '4.8x outlier reel',
        payload: { creator_handle: 'blake.ridder', views: 1200000 },
        pos_x: 120,
        pos_y: 80,
        is_selected: true,
      }),
    });
    assert.equal(createRes.status, 201);
    const createdJson = (await createRes.json()) as { item: StrategyBoardItemRow };
    assert.equal(createdJson.item.user_id, 'user-alpha');
    assert.equal(createdJson.item.board_id, 'board-1');
    assert.equal(createdJson.item.item_type, 'reel');
    assert.equal(createdJson.item.pos_x, 120);
    assert.equal(createdJson.item.is_selected, true);

    // Create item on board-2 for user-alpha
    const createBoard2Res = await fetch(`${baseUrl}/api/board/items`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-test-user': 'user-alpha',
      },
      body: JSON.stringify({
        board_id: 'board-2',
        item_type: 'note',
        title: 'Secondary Board Note',
        body: 'Lighting checklist',
      }),
    });
    assert.equal(createBoard2Res.status, 201);

    // GET filtered to board-1 returns only board-1 item
    const getBoard1 = await fetch(`${baseUrl}/api/board/items?boardId=board-1`, {
      headers: { 'x-test-user': 'user-alpha' },
    });
    assert.equal(getBoard1.status, 200);
    const board1Json = (await getBoard1.json()) as { items: StrategyBoardItemRow[] };
    assert.equal(board1Json.items.length, 1);
    assert.equal(board1Json.items[0].id, createdJson.item.id);

    // Cross-user isolation: user-beta sees 0 items and cannot PATCH or DELETE user-alpha's item
    const getBeta = await fetch(`${baseUrl}/api/board/items?boardId=board-1`, {
      headers: { 'x-test-user': 'user-beta' },
    });
    assert.equal(getBeta.status, 200);
    const betaJson = (await getBeta.json()) as { items: StrategyBoardItemRow[] };
    assert.equal(betaJson.items.length, 0);

    const patchByBeta = await fetch(`${baseUrl}/api/board/items/${createdJson.item.id}`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        'x-test-user': 'user-beta',
      },
      body: JSON.stringify({ pos_x: 999 }),
    });
    assert.equal(patchByBeta.status, 404);

    // Owner can PATCH coordinates and selection
    const patchByOwner = await fetch(`${baseUrl}/api/board/items/${createdJson.item.id}`, {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
        'x-test-user': 'user-alpha',
      },
      body: JSON.stringify({ pos_x: 340, pos_y: 210, is_selected: false }),
    });
    assert.equal(patchByOwner.status, 200);
    const patchedJson = (await patchByOwner.json()) as { item: StrategyBoardItemRow };
    assert.equal(patchedJson.item.pos_x, 340);
    assert.equal(patchedJson.item.pos_y, 210);
    assert.equal(patchedJson.item.is_selected, false);

    // Owner can DELETE
    const delByOwner = await fetch(`${baseUrl}/api/board/items/${createdJson.item.id}`, {
      method: 'DELETE',
      headers: { 'x-test-user': 'user-alpha' },
    });
    assert.equal(delByOwner.status, 200);

    const afterDel = await fetch(`${baseUrl}/api/board/items?boardId=board-1`, {
      headers: { 'x-test-user': 'user-alpha' },
    });
    const afterJson = (await afterDel.json()) as { items: StrategyBoardItemRow[] };
    assert.equal(afterJson.items.length, 0);
  });
});
