export type CanvasToolsSize = 'standard' | 'large';

export const CANVAS_TOOLS_SIZE_STORAGE_KEY = 'youtumax_canvas_tools_size';

export function sanitizeCanvasToolsSize(raw: unknown): CanvasToolsSize {
  return raw === 'large' ? 'large' : 'standard';
}

export function toggleCanvasToolsSize(current: CanvasToolsSize): CanvasToolsSize {
  return current === 'large' ? 'standard' : 'large';
}

function resolveStorage<T extends Pick<Storage, 'getItem'> | Pick<Storage, 'setItem'>>(
  storage: T | null | undefined
): T | Storage | null {
  if (storage !== undefined) return storage;
  return typeof window !== 'undefined' ? window.localStorage : null;
}

export function loadCanvasToolsSize(
  storage?: Pick<Storage, 'getItem'> | null
): CanvasToolsSize {
  const target = resolveStorage(storage);
  if (!target) return 'standard';
  try {
    return sanitizeCanvasToolsSize(target.getItem(CANVAS_TOOLS_SIZE_STORAGE_KEY));
  } catch {
    return 'standard';
  }
}

export function saveCanvasToolsSize(
  size: CanvasToolsSize,
  storage?: Pick<Storage, 'setItem'> | null
): void {
  const target = resolveStorage(storage);
  if (!target) return;
  try {
    target.setItem(CANVAS_TOOLS_SIZE_STORAGE_KEY, sanitizeCanvasToolsSize(size));
  } catch {
    // ignore storage quota or private-mode restrictions
  }
}
