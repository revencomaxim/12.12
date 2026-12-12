import crypto from 'node:crypto';
import express, { type Response } from 'express';
import type { SupabaseClient } from '@supabase/supabase-js';
import { requireVerifiedUserOrGuest, type AuthRequest } from '../middleware/auth.ts';
import { getSupabaseAdminClient } from '../services/reelsDatabaseService.ts';

export type TimelineItemType = 'reel' | 'transcript' | 'script' | 'task' | 'note';
export type TimelineItemStatus = 'active' | 'done' | 'archived';

export interface TimelineItemRow {
  id: string;
  user_id: string;
  tab_name: string;
  item_type: TimelineItemType;
  title: string;
  ref_shortcode: string | null;
  scheduled_for: string | null;
  status: TimelineItemStatus;
  payload: Record<string, unknown>;
  created_at: string;
  updated_at: string;
}

export interface TimelineItemsRouterDependencies {
  getSupabase?: () => SupabaseClient | null;
  authMiddleware?: typeof requireVerifiedUserOrGuest;
  nowIso?: () => string;
}

const VALID_TIMELINE_ITEM_TYPES = new Set<TimelineItemType>([
  'reel',
  'transcript',
  'script',
  'task',
  'note',
]);

const VALID_TIMELINE_STATUSES = new Set<TimelineItemStatus>([
  'active',
  'done',
  'archived',
]);

/**
 * Resilient in-memory fallback per user ONLY when `public.timeline_items` has not yet been
 * provisioned in a sandbox Supabase database (`42P01` / `PGRST205`). When `public.timeline_items`
 * exists in Supabase, all reads/writes persist directly to Supabase via `service_role`.
 */
const memoryFallbackByUser = new Map<string, TimelineItemRow[]>();

export function clearTimelineMemoryFallback(): void {
  memoryFallbackByUser.clear();
}

export function getTimelineActorUserId(req: AuthRequest): string {
  const actorId = req.verifiedActor?.id || req.user?.uid || '';
  return String(actorId).trim();
}

export function normalizeTimelineTabName(raw: unknown): string {
  const cleaned = typeof raw === 'string' ? raw.replace(/\s+/g, ' ').trim() : '';
  return (cleaned || 'Upcoming').slice(0, 60);
}

export function normalizeTimelineItemType(raw: unknown): TimelineItemType | null {
  if (typeof raw !== 'string') return null;
  const lower = raw.trim().toLowerCase() as TimelineItemType;
  return VALID_TIMELINE_ITEM_TYPES.has(lower) ? lower : null;
}

export function normalizeTimelineStatus(raw: unknown): TimelineItemStatus {
  if (typeof raw === 'string') {
    const lower = raw.trim().toLowerCase() as TimelineItemStatus;
    if (VALID_TIMELINE_STATUSES.has(lower)) return lower;
  }
  return 'active';
}

export function sanitizeTimelinePayload(raw: unknown): Record<string, unknown> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return {};
  }
  return raw as Record<string, unknown>;
}

function isMissingTimelineTableError(err: { message?: string; code?: string } | null): boolean {
  if (!err) return false;
  const msg = String(err.message || '');
  const code = String(err.code || '');
  return (
    code === '42P01' ||
    code === 'PGRST205' ||
    /timeline_items.*does not exist/i.test(msg) ||
    /could not find the table .*timeline_items/i.test(msg)
  );
}

function extractMissingColumnName(err: { message?: string; code?: string } | null): string | null {
  if (!err) return null;
  const msg = String(err.message || '');
  const m1 = msg.match(/column\s+"?([a-zA-Z0-9_]+)"?\s+of\s+relation/i);
  if (m1?.[1]) return m1[1];
  const m2 = msg.match(/Could not find the '([a-zA-Z0-9_]+)' column/i);
  if (m2?.[1]) return m2[1];
  return null;
}

function normalizeRowFromDb(raw: Record<string, unknown>): TimelineItemRow {
  const scheduled =
    typeof raw.scheduled_for === 'string'
      ? raw.scheduled_for
      : typeof raw.scheduled_date === 'string'
        ? raw.scheduled_date
        : null;
  return {
    id: String(raw.id || crypto.randomUUID()),
    user_id: String(raw.user_id || ''),
    tab_name: normalizeTimelineTabName(raw.tab_name),
    item_type: normalizeTimelineItemType(raw.item_type) || 'note',
    title: String(raw.title || 'Untitled Item').slice(0, 240),
    ref_shortcode:
      typeof raw.ref_shortcode === 'string' && raw.ref_shortcode.trim()
        ? raw.ref_shortcode.trim().slice(0, 80)
        : null,
    scheduled_for: scheduled,
    status: normalizeTimelineStatus(raw.status),
    payload: sanitizeTimelinePayload(raw.payload),
    created_at:
      typeof raw.created_at === 'string' ? raw.created_at : new Date().toISOString(),
    updated_at:
      typeof raw.updated_at === 'string' ? raw.updated_at : new Date().toISOString(),
  };
}

function extractOrderedTabs(items: TimelineItemRow[]): string[] {
  const tabs: string[] = ['Upcoming'];
  const seen = new Set<string>(['upcoming']);
  for (const item of items) {
    const clean = normalizeTimelineTabName(item.tab_name);
    const key = clean.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      tabs.push(clean);
    }
  }
  return tabs;
}

/**
 * Shared server-side write helper used by both `POST /api/timeline/items` and The Brain's
 * `add_to_timeline` Gemini tool so writes always pass through identical `service_role` validation.
 */
export async function insertTimelineItemForUser(params: {
  userId: string;
  tabName?: string;
  itemType?: string;
  title: string;
  refShortcode?: string | null;
  scheduledFor?: string | null;
  status?: TimelineItemStatus;
  payload?: Record<string, unknown>;
  id?: string;
  supabase?: SupabaseClient | null;
  nowIso?: () => string;
}): Promise<{ item: TimelineItemRow; storage: 'supabase' | 'memory-fallback' }> {
  const now = (params.nowIso ?? (() => new Date().toISOString()))();
  const cleanUserId = String(params.userId || '').trim();
  const itemType = normalizeTimelineItemType(params.itemType ?? 'note') || 'note';
  const tabName = normalizeTimelineTabName(params.tabName);
  const title =
    typeof params.title === 'string' && params.title.trim()
      ? params.title.trim().slice(0, 240)
      : 'Untitled Timeline Item';
  const refShortcode =
    typeof params.refShortcode === 'string' && params.refShortcode.trim()
      ? params.refShortcode.trim().slice(0, 80)
      : null;
  const scheduledFor =
    typeof params.scheduledFor === 'string' && params.scheduledFor.trim()
      ? params.scheduledFor.trim().slice(0, 80)
      : null;
  const status = normalizeTimelineStatus(params.status);
  const payload = sanitizeTimelinePayload(params.payload);
  const id =
    typeof params.id === 'string' && /^[A-Za-z0-9:_-]{4,120}$/.test(params.id.trim())
      ? params.id.trim()
      : crypto.randomUUID();

  const row: TimelineItemRow = {
    id,
    user_id: cleanUserId,
    tab_name: tabName,
    item_type: itemType,
    title,
    ref_shortcode: refShortcode,
    scheduled_for: scheduledFor,
    status,
    payload,
    created_at: now,
    updated_at: now,
  };

  const supabase =
    params.supabase !== undefined ? params.supabase : getSupabaseAdminClient();

  if (supabase && cleanUserId) {
    let candidate: Record<string, unknown> = { ...row };
    for (let attempt = 0; attempt < 4; attempt++) {
      const { data, error } = await supabase
        .from('timeline_items')
        .insert(candidate)
        .select('*')
        .single();
      if (!error && data) {
        return { item: normalizeRowFromDb(data as Record<string, unknown>), storage: 'supabase' };
      }
      if (isMissingTimelineTableError(error)) {
        break;
      }
      const missingCol = extractMissingColumnName(error);
      if (missingCol && missingCol in candidate) {
        delete candidate[missingCol];
        continue;
      }
      throw new Error(error?.message || 'Could not insert timeline item.');
    }
  }

  // Fallback only if Supabase is unconfigured or table isn't provisioned yet
  const existing = memoryFallbackByUser.get(cleanUserId) || [];
  const next = [row, ...existing];
  memoryFallbackByUser.set(cleanUserId, next);
  return { item: row, storage: 'memory-fallback' };
}

export async function listTimelineItemsForUser(params: {
  userId: string;
  tabName?: string;
  supabase?: SupabaseClient | null;
}): Promise<{ items: TimelineItemRow[]; tabs: string[]; storage: 'supabase' | 'memory-fallback' }> {
  const cleanUserId = String(params.userId || '').trim();
  const cleanTab = typeof params.tabName === 'string' ? params.tabName.trim() : '';
  const supabase =
    params.supabase !== undefined ? params.supabase : getSupabaseAdminClient();

  if (supabase && cleanUserId) {
    let query = supabase
      .from('timeline_items')
      .select('*')
      .eq('user_id', cleanUserId)
      .order('created_at', { ascending: false });

    if (cleanTab) {
      query = query.eq('tab_name', cleanTab);
    }

    const { data, error } = await query;
    if (!error && Array.isArray(data)) {
      const items = (data as Array<Record<string, unknown>>).map(normalizeRowFromDb);
      return { items, tabs: extractOrderedTabs(items), storage: 'supabase' };
    }
    if (!isMissingTimelineTableError(error)) {
      throw new Error(error?.message || 'Could not fetch timeline items.');
    }
  }

  const allLocal = memoryFallbackByUser.get(cleanUserId) || [];
  const filtered = cleanTab
    ? allLocal.filter((i) => i.tab_name.toLowerCase() === cleanTab.toLowerCase())
    : allLocal;
  return {
    items: filtered,
    tabs: extractOrderedTabs(allLocal),
    storage: 'memory-fallback',
  };
}

export function createTimelineItemsRouter(deps?: TimelineItemsRouterDependencies) {
  const router = express.Router();
  const resolveSupabase = deps?.getSupabase ?? (() => getSupabaseAdminClient());
  const authGuard = deps?.authMiddleware ?? requireVerifiedUserOrGuest;
  const nowIso = deps?.nowIso ?? (() => new Date().toISOString());

  /**
   * GET /api/timeline/items?tab=...
   * Returns all persisted Timeline items & dynamic tab names scoped to the verified user.
   */
  router.get('/api/timeline/items', authGuard, async (req: AuthRequest, res: Response) => {
    try {
      const userId = getTimelineActorUserId(req);
      if (!userId) {
        return res.status(401).json({
          error: 'Authentication required to load timeline items.',
          code: 'AUTH_REQUIRED',
        });
      }

      const tabParam =
        typeof req.query.tab === 'string'
          ? req.query.tab
          : typeof req.query.tab_name === 'string'
            ? req.query.tab_name
            : '';

      const result = await listTimelineItemsForUser({
        userId,
        tabName: tabParam,
        supabase: resolveSupabase(),
      });

      return res.json(result);
    } catch (err) {
      return res.status(500).json({
        error: err instanceof Error ? err.message : 'Could not fetch timeline items.',
        code: 'TIMELINE_FETCH_FAILED',
      });
    }
  });

  /**
   * POST /api/timeline/items
   * Creates a new Timeline item (and implicitly any custom `tab_name`) strictly scoped to the verified user.
   */
  router.post('/api/timeline/items', authGuard, async (req: AuthRequest, res: Response) => {
    try {
      const userId = getTimelineActorUserId(req);
      if (!userId) {
        return res.status(401).json({
          error: 'Authentication required to create timeline items.',
          code: 'AUTH_REQUIRED',
        });
      }

      const raw = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<
        string,
        unknown
      >;
      const rawType = raw.item_type ?? raw.itemType ?? 'note';
      const itemType = normalizeTimelineItemType(rawType);
      if (!itemType) {
        return res.status(400).json({
          error: 'Invalid item_type. Expected reel, transcript, script, task, or note.',
          code: 'INVALID_ITEM_TYPE',
        });
      }

      const result = await insertTimelineItemForUser({
        userId,
        tabName: String(raw.tab_name ?? raw.tabName ?? 'Upcoming'),
        itemType,
        title: String(raw.title || 'Untitled Timeline Item'),
        refShortcode:
          typeof (raw.ref_shortcode ?? raw.refShortcode) === 'string'
            ? String(raw.ref_shortcode ?? raw.refShortcode)
            : null,
        scheduledFor:
          typeof (raw.scheduled_for ?? raw.scheduledFor) === 'string'
            ? String(raw.scheduled_for ?? raw.scheduledFor)
            : null,
        status: normalizeTimelineStatus(raw.status),
        payload: sanitizeTimelinePayload(raw.payload),
        id: typeof raw.id === 'string' ? raw.id : undefined,
        supabase: resolveSupabase(),
        nowIso,
      });

      return res.status(201).json(result);
    } catch (err) {
      return res.status(500).json({
        error: err instanceof Error ? err.message : 'Could not create timeline item.',
        code: 'TIMELINE_CREATE_FAILED',
      });
    }
  });

  /**
   * PATCH /api/timeline/items/:id
   * Updates tab_name, title, status, scheduled_for, or payload for a timeline item owned by the verified user.
   */
  router.patch('/api/timeline/items/:id', authGuard, async (req: AuthRequest, res: Response) => {
    try {
      const userId = getTimelineActorUserId(req);
      if (!userId) {
        return res.status(401).json({
          error: 'Authentication required to update timeline items.',
          code: 'AUTH_REQUIRED',
        });
      }

      const id = String(req.params.id || '').trim();
      if (!id) {
        return res.status(400).json({
          error: 'Missing timeline item id.',
          code: 'INVALID_ITEM_ID',
        });
      }

      const raw = (req.body && typeof req.body === 'object' ? req.body : {}) as Record<
        string,
        unknown
      >;
      const patch: Record<string, unknown> = {
        updated_at: nowIso(),
      };
      if (raw.tab_name !== undefined || raw.tabName !== undefined) {
        patch.tab_name = normalizeTimelineTabName(raw.tab_name ?? raw.tabName);
      }
      if (typeof raw.title === 'string') {
        patch.title = raw.title.trim().slice(0, 240) || 'Untitled Timeline Item';
      }
      if (raw.status !== undefined) {
        patch.status = normalizeTimelineStatus(raw.status);
      }
      if (raw.scheduled_for !== undefined || raw.scheduledFor !== undefined) {
        const val = raw.scheduled_for ?? raw.scheduledFor;
        patch.scheduled_for = typeof val === 'string' && val.trim() ? val.trim().slice(0, 80) : null;
      }
      if (raw.payload !== undefined) {
        patch.payload = sanitizeTimelinePayload(raw.payload);
      }

      const supabase = resolveSupabase();
      if (supabase) {
        let candidate: Record<string, unknown> = { ...patch };
        for (let attempt = 0; attempt < 3; attempt++) {
          const { data, error } = await supabase
            .from('timeline_items')
            .update(candidate)
            .eq('id', id)
            .eq('user_id', userId)
            .select('*')
            .maybeSingle();
          if (!error) {
            if (!data) {
              return res.status(404).json({
                error: 'Timeline item not found.',
                code: 'TIMELINE_ITEM_NOT_FOUND',
              });
            }
            return res.json({
              item: normalizeRowFromDb(data as Record<string, unknown>),
              storage: 'supabase',
            });
          }
          if (isMissingTimelineTableError(error)) {
            break;
          }
          const missingCol = extractMissingColumnName(error);
          if (missingCol && missingCol in candidate) {
            delete candidate[missingCol];
            continue;
          }
          return res.status(500).json({ error: error.message, code: 'TIMELINE_UPDATE_FAILED' });
        }
      }

      const existing = memoryFallbackByUser.get(userId) || [];
      const idx = existing.findIndex((i) => i.id === id);
      if (idx < 0) {
        return res.status(404).json({
          error: 'Timeline item not found.',
          code: 'TIMELINE_ITEM_NOT_FOUND',
        });
      }
      const updated: TimelineItemRow = {
        ...existing[idx],
        ...(patch.tab_name ? { tab_name: String(patch.tab_name) } : {}),
        ...(patch.title ? { title: String(patch.title) } : {}),
        ...(patch.status ? { status: normalizeTimelineStatus(patch.status) } : {}),
        ...(patch.scheduled_for !== undefined
          ? { scheduled_for: patch.scheduled_for as string | null }
          : {}),
        ...(patch.payload ? { payload: sanitizeTimelinePayload(patch.payload) } : {}),
        updated_at: String(patch.updated_at),
      };
      const next = [...existing];
      next[idx] = updated;
      memoryFallbackByUser.set(userId, next);
      return res.json({ item: updated, storage: 'memory-fallback' });
    } catch (err) {
      return res.status(500).json({
        error: err instanceof Error ? err.message : 'Could not update timeline item.',
        code: 'TIMELINE_UPDATE_FAILED',
      });
    }
  });

  /**
   * DELETE /api/timeline/items/:id
   * Deletes a Timeline item strictly owned by the verified user.
   */
  router.delete('/api/timeline/items/:id', authGuard, async (req: AuthRequest, res: Response) => {
    try {
      const userId = getTimelineActorUserId(req);
      if (!userId) {
        return res.status(401).json({
          error: 'Authentication required to delete timeline items.',
          code: 'AUTH_REQUIRED',
        });
      }

      const id = String(req.params.id || '').trim();
      if (!id) {
        return res.status(400).json({
          error: 'Missing timeline item id.',
          code: 'INVALID_ITEM_ID',
        });
      }

      const supabase = resolveSupabase();
      if (supabase) {
        const { data, error } = await supabase
          .from('timeline_items')
          .delete()
          .eq('id', id)
          .eq('user_id', userId)
          .select('id')
          .maybeSingle();
        if (!error) {
          if (!data) {
            return res.status(404).json({
              error: 'Timeline item not found.',
              code: 'TIMELINE_ITEM_NOT_FOUND',
            });
          }
          return res.json({ deletedId: id, ok: true, storage: 'supabase' });
        }
        if (!isMissingTimelineTableError(error)) {
          return res.status(500).json({ error: error.message, code: 'TIMELINE_DELETE_FAILED' });
        }
      }

      const existing = memoryFallbackByUser.get(userId) || [];
      const next = existing.filter((i) => i.id !== id);
      if (next.length === existing.length) {
        return res.status(404).json({
          error: 'Timeline item not found.',
          code: 'TIMELINE_ITEM_NOT_FOUND',
        });
      }
      memoryFallbackByUser.set(userId, next);
      return res.json({ deletedId: id, ok: true, storage: 'memory-fallback' });
    } catch (err) {
      return res.status(500).json({
        error: err instanceof Error ? err.message : 'Could not delete timeline item.',
        code: 'TIMELINE_DELETE_FAILED',
      });
    }
  });

  return router;
}
