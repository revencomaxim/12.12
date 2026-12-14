import crypto from 'node:crypto';
import express, { type Response } from 'express';
import type { SupabaseClient } from '@supabase/supabase-js';
import { requireVerifiedUserOrGuest, type AuthRequest } from '../middleware/auth.ts';
import { getSupabaseAdminClient } from '../services/reelsDatabaseService.ts';

export type StrategyBoardItemType = 'reel' | 'breakdown' | 'script' | 'note';

export interface StrategyBoardItemRow {
  id: string;
  user_id: string;
  board_id: string;
  item_type: StrategyBoardItemType;
  ref_id: string | null;
  title: string;
  body: string;
  payload: Record<string, unknown>;
  pos_x: number;
  pos_y: number;
  is_selected: boolean;
  created_at?: string;
  updated_at?: string;
}

export interface BoardItemsRouterDependencies {
  getSupabase?: () => SupabaseClient | null;
  authMiddleware?: typeof requireVerifiedUserOrGuest;
  nowIso?: () => string;
}

const VALID_ITEM_TYPES = new Set<StrategyBoardItemType>([
  'reel',
  'breakdown',
  'script',
  'note',
]);

export function getBoardActorUserId(req: AuthRequest): string {
  const actorId = req.verifiedActor?.id || req.user?.uid || '';
  return String(actorId).trim();
}

export function normalizeBoardId(raw: unknown): string {
  const cleaned = typeof raw === 'string' ? raw.trim() : '';
  return (cleaned || 'default-board').slice(0, 120);
}

export function normalizeItemType(raw: unknown): StrategyBoardItemType | null {
  if (typeof raw !== 'string') return null;
  const lower = raw.trim().toLowerCase() as StrategyBoardItemType;
  return VALID_ITEM_TYPES.has(lower) ? lower : null;
}

export function sanitizeFiniteCoord(raw: unknown, fallback: number): number {
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    return Math.max(-20_000, Math.min(20_000, Math.round(raw)));
  }
  if (typeof raw === 'string' && raw.trim()) {
    const parsed = Number(raw);
    if (Number.isFinite(parsed)) {
      return Math.max(-20_000, Math.min(20_000, Math.round(parsed)));
    }
  }
  return fallback;
}

export function sanitizePayloadObject(raw: unknown): Record<string, unknown> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return {};
  }
  return raw as Record<string, unknown>;
}

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function normalizeBoardItemUuid(rawId: unknown): string {
  if (typeof rawId === 'string' && UUID_REGEX.test(rawId.trim())) {
    return rawId.trim().toLowerCase();
  }
  return crypto.randomUUID();
}

function classifySupabaseBoardError(err: { message?: string; code?: string } | null): {
  status: number;
  error: string;
  code: string;
  isUnprovisioned?: boolean;
  isDuplicate?: boolean;
  isInvalidSyntax?: boolean;
} {
  const msg = String(err?.message || 'Database request failed.');
  const pgCode = String(err?.code || '');
  if (
    pgCode === '42P01' ||
    pgCode === 'PGRST205' ||
    /strategy_board_items.*does not exist/i.test(msg)
  ) {
    return {
      status: 503,
      error: 'Strategy Board table is not provisioned in Supabase yet.',
      code: 'BOARD_TABLE_UNPROVISIONED',
      isUnprovisioned: true,
    };
  }
  if (pgCode === '23505' || /duplicate key/i.test(msg)) {
    return {
      status: 409,
      error: 'Board item already exists.',
      code: 'BOARD_ITEM_DUPLICATE',
      isDuplicate: true,
    };
  }
  if (pgCode === '22P02' || /invalid input syntax/i.test(msg)) {
    return {
      status: 400,
      error: 'Invalid board item identifier or field format.',
      code: 'BOARD_INVALID_INPUT',
      isInvalidSyntax: true,
    };
  }
  return {
    status: 500,
    error: msg.slice(0, 300),
    code: 'BOARD_DB_ERROR',
  };
}

export function createBoardItemsRouter(deps?: BoardItemsRouterDependencies) {
  const router = express.Router();
  const resolveSupabase = deps?.getSupabase ?? (() => getSupabaseAdminClient());
  const authGuard = deps?.authMiddleware ?? requireVerifiedUserOrGuest;
  const nowIso = deps?.nowIso ?? (() => new Date().toISOString());

  /**
   * GET /api/board/items?boardId=...
   * Returns all persisted Strategy Board items scoped to the verified user (and optional boardId).
   */
  router.get('/api/board/items', authGuard, async (req: AuthRequest, res: Response) => {
    try {
      const userId = getBoardActorUserId(req);
      if (!userId) {
        return res.status(401).json({
          error: 'Authentication required to load board items.',
          code: 'AUTH_REQUIRED',
        });
      }

      const supabase = resolveSupabase();
      if (!supabase) {
        return res.status(503).json({
          error: 'Supabase is not configured on this server.',
          code: 'SUPABASE_UNCONFIGURED',
        });
      }

      const boardIdParam =
        typeof req.query.boardId === 'string' ? req.query.boardId.trim().slice(0, 120) : '';

      let query = supabase
        .from('strategy_board_items')
        .select('*')
        .eq('user_id', userId)
        .order('created_at', { ascending: true });

      if (boardIdParam) {
        query = query.eq('board_id', boardIdParam);
      }

      const { data, error } = await query;
      if (error) {
        const mapped = classifySupabaseBoardError(error);
        return res.status(mapped.status).json({ error: mapped.error, code: mapped.code });
      }

      return res.json({ items: Array.isArray(data) ? data : [] });
    } catch (err) {
      return res.status(500).json({
        error: err instanceof Error ? err.message : 'Could not fetch board items.',
        code: 'BOARD_FETCH_FAILED',
      });
    }
  });

  /**
   * POST /api/board/items
   * Inserts a new Strategy Board item scoped strictly to the verified user.
   */
  router.post('/api/board/items', authGuard, async (req: AuthRequest, res: Response) => {
    try {
      const userId = getBoardActorUserId(req);
      if (!userId) {
        return res.status(401).json({
          error: 'Authentication required to save board items.',
          code: 'AUTH_REQUIRED',
        });
      }

      const supabase = resolveSupabase();
      if (!supabase) {
        return res.status(503).json({
          error: 'Supabase is not configured on this server.',
          code: 'SUPABASE_UNCONFIGURED',
        });
      }

      const raw = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<
        string,
        unknown
      >;
      const itemType = normalizeItemType(raw.item_type ?? raw.itemType ?? 'note');
      if (!itemType) {
        return res.status(400).json({
          error: 'Invalid item_type. Expected reel, breakdown, script, or note.',
          code: 'INVALID_ITEM_TYPE',
        });
      }

      const title =
        typeof raw.title === 'string' && raw.title.trim()
          ? raw.title.trim().slice(0, 240)
          : 'Untitled Card';
      const bodyText =
        typeof raw.body === 'string' ? raw.body.slice(0, 12_000) : '';
      const boardId = normalizeBoardId(raw.board_id ?? raw.boardId);
      const refIdRaw = raw.ref_id ?? raw.refId;
      const refId =
        typeof refIdRaw === 'string' && refIdRaw.trim()
          ? refIdRaw.trim().slice(0, 180)
          : null;
      const payload = sanitizePayloadObject(raw.payload);
      const posX = sanitizeFiniteCoord(raw.pos_x ?? raw.posX, 40);
      const posY = sanitizeFiniteCoord(raw.pos_y ?? raw.posY, 40);
      const isSelected = Boolean(raw.is_selected ?? raw.isSelected ?? false);
      const id = normalizeBoardItemUuid(raw.id);
      const timestamp = nowIso();

      const insertRow: StrategyBoardItemRow = {
        id,
        user_id: userId,
        board_id: boardId,
        item_type: itemType,
        ref_id: refId,
        title,
        body: bodyText,
        payload,
        pos_x: posX,
        pos_y: posY,
        is_selected: isSelected,
        created_at: timestamp,
        updated_at: timestamp,
      };

      const { data, error } = await supabase
        .from('strategy_board_items')
        .insert(insertRow)
        .select('*')
        .single();

      if (error) {
        const mapped = classifySupabaseBoardError(error);
        if (mapped.isDuplicate) {
          // Idempotent success: return existing or latest row on duplicate click
          const { data: existingRow } = await supabase
            .from('strategy_board_items')
            .select('*')
            .eq('id', id)
            .eq('user_id', userId)
            .maybeSingle();
          return res.status(200).json({ item: existingRow || insertRow, deduped: true });
        }
        if (mapped.isUnprovisioned || mapped.status >= 500) {
          // Graceful non-500 fallback when strategy_board_items table or FK/schema lags behind client sync
          console.warn(`[BoardItems] Non-fatal Supabase insert fallback (${mapped.code}): ${mapped.error}`);
          return res.status(201).json({
            item: insertRow,
            storage: 'local-fallback',
            warning: mapped.code,
          });
        }
        return res.status(mapped.status).json({ error: mapped.error, code: mapped.code });
      }

      return res.status(201).json({ item: data || insertRow, storage: 'supabase' });
    } catch (err) {
      return res.status(500).json({
        error: err instanceof Error ? err.message : 'Could not create board item.',
        code: 'BOARD_CREATE_FAILED',
      });
    }
  });

  /**
   * PATCH /api/board/items/:id
   * Updates position, selection, title, body, or payload for a board item owned by the verified user.
   */
  router.patch('/api/board/items/:id', authGuard, async (req: AuthRequest, res: Response) => {
    try {
      const userId = getBoardActorUserId(req);
      if (!userId) {
        return res.status(401).json({
          error: 'Authentication required to update board items.',
          code: 'AUTH_REQUIRED',
        });
      }

      const id = String(req.params.id || '').trim();
      if (!id) {
        return res.status(400).json({
          error: 'Missing board item id.',
          code: 'INVALID_ITEM_ID',
        });
      }

      const supabase = resolveSupabase();
      if (!supabase) {
        return res.status(503).json({
          error: 'Supabase is not configured on this server.',
          code: 'SUPABASE_UNCONFIGURED',
        });
      }

      const raw = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<
        string,
        unknown
      >;
      const patch: Record<string, unknown> = {
        updated_at: nowIso(),
      };

      if (typeof raw.title === 'string') {
        patch.title = raw.title.trim().slice(0, 240) || 'Untitled Card';
      }
      if (typeof raw.body === 'string') {
        patch.body = raw.body.slice(0, 12_000);
      }
      if (raw.payload !== undefined) {
        patch.payload = sanitizePayloadObject(raw.payload);
      }
      if (raw.pos_x !== undefined || raw.posX !== undefined) {
        patch.pos_x = sanitizeFiniteCoord(raw.pos_x ?? raw.posX, 0);
      }
      if (raw.pos_y !== undefined || raw.posY !== undefined) {
        patch.pos_y = sanitizeFiniteCoord(raw.pos_y ?? raw.posY, 0);
      }
      if (raw.is_selected !== undefined || raw.isSelected !== undefined) {
        patch.is_selected = Boolean(raw.is_selected ?? raw.isSelected);
      }
      if (raw.board_id !== undefined || raw.boardId !== undefined) {
        patch.board_id = normalizeBoardId(raw.board_id ?? raw.boardId);
      }

      const { data, error } = await supabase
        .from('strategy_board_items')
        .update(patch)
        .eq('id', id)
        .eq('user_id', userId)
        .select('*')
        .maybeSingle();

      if (error) {
        const mapped = classifySupabaseBoardError(error);
        return res.status(mapped.status).json({ error: mapped.error, code: mapped.code });
      }
      if (!data) {
        return res.status(404).json({
          error: 'Board item not found.',
          code: 'BOARD_ITEM_NOT_FOUND',
        });
      }

      return res.json({ item: data });
    } catch (err) {
      return res.status(500).json({
        error: err instanceof Error ? err.message : 'Could not update board item.',
        code: 'BOARD_UPDATE_FAILED',
      });
    }
  });

  /**
   * DELETE /api/board/items/:id
   * Deletes a Strategy Board item strictly owned by the verified user.
   */
  router.delete('/api/board/items/:id', authGuard, async (req: AuthRequest, res: Response) => {
    try {
      const userId = getBoardActorUserId(req);
      if (!userId) {
        return res.status(401).json({
          error: 'Authentication required to delete board items.',
          code: 'AUTH_REQUIRED',
        });
      }

      const id = String(req.params.id || '').trim();
      if (!id) {
        return res.status(400).json({
          error: 'Missing board item id.',
          code: 'INVALID_ITEM_ID',
        });
      }

      const supabase = resolveSupabase();
      if (!supabase) {
        return res.status(503).json({
          error: 'Supabase is not configured on this server.',
          code: 'SUPABASE_UNCONFIGURED',
        });
      }

      const { data, error } = await supabase
        .from('strategy_board_items')
        .delete()
        .eq('id', id)
        .eq('user_id', userId)
        .select('id')
        .maybeSingle();

      if (error) {
        const mapped = classifySupabaseBoardError(error);
        return res.status(mapped.status).json({ error: mapped.error, code: mapped.code });
      }
      if (!data) {
        return res.status(404).json({
          error: 'Board item not found.',
          code: 'BOARD_ITEM_NOT_FOUND',
        });
      }

      return res.json({ deletedId: id, ok: true });
    } catch (err) {
      return res.status(500).json({
        error: err instanceof Error ? err.message : 'Could not delete board item.',
        code: 'BOARD_DELETE_FAILED',
      });
    }
  });

  return router;
}
