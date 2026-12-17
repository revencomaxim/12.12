import { aiFetch } from './aiClientUtils';
import type {
  CreateStrategyBoardItemInput,
  StrategyBoardItem,
} from '../types/strategyBoardItem';

const LOCAL_STORAGE_PREFIX = 'youtumax_strategy_board_items_v1';

function buildLocalKey(userId: string, boardId: string): string {
  const safeUid = (userId || 'guest').trim() || 'guest';
  const safeBoard = (boardId || 'default-board').trim() || 'default-board';
  return `${LOCAL_STORAGE_PREFIX}:${safeUid}:${safeBoard}`;
}

export function loadLocalStrategyBoardItems(
  userId: string,
  boardId: string
): StrategyBoardItem[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(buildLocalKey(userId, boardId));
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as StrategyBoardItem[]) : [];
  } catch {
    return [];
  }
}

export function saveLocalStrategyBoardItems(
  userId: string,
  boardId: string,
  items: StrategyBoardItem[]
): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(buildLocalKey(userId, boardId), JSON.stringify(items));
  } catch {
    // ignore storage quota errors
  }
}

function estimateCardBox(item: Pick<StrategyBoardItem, 'item_type' | 'pos_x' | 'pos_y'>) {
  const dims =
    item.item_type === 'reel'
      ? { w: 280, h: 330 }
      : item.item_type === 'breakdown'
        ? { w: 540, h: 320 }
        : item.item_type === 'script'
          ? { w: 480, h: 280 }
          : { w: 340, h: 270 };
  return {
    left: item.pos_x,
    top: item.pos_y,
    right: item.pos_x + dims.w,
    bottom: item.pos_y + dims.h,
  };
}

export function computeNextCardDropPosition(existing: StrategyBoardItem[]): {
  pos_x: number;
  pos_y: number;
} {
  if (existing.length === 0) {
    return { pos_x: 24, pos_y: 24 };
  }

  const gap = 24;
  const candW = 340;
  const candH = 320;
  const colPositions = [24, 388, 752];
  const existingBoxes = existing.map(estimateCardBox);

  for (let row = 0; row < 40; row++) {
    const posY = 24 + row * 350;
    for (const posX of colPositions) {
      const candRight = posX + candW;
      const candBottom = posY + candH;
      const collides = existingBoxes.some(
        (box) =>
          posX < box.right + gap &&
          candRight + gap > box.left &&
          posY < box.bottom + gap &&
          candBottom + gap > box.top
      );
      if (!collides) {
        return { pos_x: posX, pos_y: posY };
      }
    }
  }

  const fallbackRow = Math.floor(existing.length / 3);
  return {
    pos_x: colPositions[existing.length % 3],
    pos_y: 24 + fallbackRow * 350,
  };
}

export async function fetchStrategyBoardItems(
  userId: string,
  boardId: string,
  profileId?: string
): Promise<{ items: StrategyBoardItem[]; source: 'remote' | 'local' }> {
  try {
    const qs = new URLSearchParams({ boardId });
    if (profileId && profileId.trim()) {
      qs.set('profileId', profileId.trim());
    }
    const res = await aiFetch(`/api/board/items?${qs.toString()}`, { method: 'GET' });
    if (res.ok) {
      const data = (await res.json()) as { items?: StrategyBoardItem[] };
      const items = Array.isArray(data.items) ? data.items : [];
      saveLocalStrategyBoardItems(userId, boardId, items);
      return { items, source: 'remote' };
    }
  } catch {
    // fall back to local store
  }
  return {
    items: loadLocalStrategyBoardItems(userId, boardId),
    source: 'local',
  };
}

function generateBoardItemUuid(): string {
  try {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
      return crypto.randomUUID();
    }
  } catch {
    // fallback below
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

const BOARD_UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function createStrategyBoardItem(
  userId: string,
  input: CreateStrategyBoardItemInput
): Promise<{ item: StrategyBoardItem; source: 'remote' | 'local' }> {
  const nowIso = new Date().toISOString();
  const localItem: StrategyBoardItem = {
    id:
      input.id && BOARD_UUID_REGEX.test(input.id.trim())
        ? input.id.trim().toLowerCase()
        : generateBoardItemUuid(),
    user_id: userId,
    board_id: input.board_id,
    item_type: input.item_type,
    ref_id: input.ref_id ?? null,
    title: input.title,
    body: input.body ?? '',
    payload: input.payload ?? {},
    pos_x: input.pos_x ?? 24,
    pos_y: input.pos_y ?? 24,
    is_selected: Boolean(input.is_selected),
    created_at: nowIso,
    updated_at: nowIso,
  };

  try {
    const res = await aiFetch('/api/board/items', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(localItem),
    });
    if (res.ok) {
      const data = (await res.json()) as { item?: StrategyBoardItem };
      const created = data.item || localItem;
      const existing = loadLocalStrategyBoardItems(userId, input.board_id);
      saveLocalStrategyBoardItems(userId, input.board_id, [
        ...existing.filter((it) => it.id !== created.id),
        created,
      ]);
      return { item: created, source: 'remote' };
    }
  } catch {
    // fallback to local persistence
  }

  const existing = loadLocalStrategyBoardItems(userId, input.board_id);
  saveLocalStrategyBoardItems(userId, input.board_id, [...existing, localItem]);
  return { item: localItem, source: 'local' };
}

export async function updateStrategyBoardItem(
  userId: string,
  boardId: string,
  id: string,
  patch: Partial<
    Pick<
      StrategyBoardItem,
      'title' | 'body' | 'payload' | 'pos_x' | 'pos_y' | 'is_selected' | 'board_id'
    >
  >
): Promise<{ item: StrategyBoardItem | null; source: 'remote' | 'local' }> {
  const existing = loadLocalStrategyBoardItems(userId, boardId);
  const nowIso = new Date().toISOString();
  let optimistic: StrategyBoardItem | null = null;
  const nextLocal = existing.map((it) => {
    if (it.id !== id) return it;
    optimistic = { ...it, ...patch, updated_at: nowIso };
    return optimistic;
  });
  saveLocalStrategyBoardItems(userId, boardId, nextLocal);

  try {
    const res = await aiFetch(`/api/board/items/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(patch),
    });
    if (res.ok) {
      const data = (await res.json()) as { item?: StrategyBoardItem };
      if (data.item) {
        saveLocalStrategyBoardItems(
          userId,
          boardId,
          nextLocal.map((it) => (it.id === id ? data.item! : it))
        );
        return { item: data.item, source: 'remote' };
      }
    }
  } catch {
    // local update already persisted
  }

  return { item: optimistic, source: 'local' };
}

export async function deleteStrategyBoardItem(
  userId: string,
  boardId: string,
  id: string
): Promise<{ ok: boolean; source: 'remote' | 'local' }> {
  const existing = loadLocalStrategyBoardItems(userId, boardId);
  saveLocalStrategyBoardItems(
    userId,
    boardId,
    existing.filter((it) => it.id !== id)
  );

  try {
    const res = await aiFetch(`/api/board/items/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });
    if (res.ok) {
      return { ok: true, source: 'remote' };
    }
  } catch {
    // local deletion persisted
  }
  return { ok: true, source: 'local' };
}
