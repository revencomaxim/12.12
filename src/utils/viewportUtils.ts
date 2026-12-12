export interface FullscreenShortcutKeyInput {
  key: string;
  metaKey?: boolean;
  ctrlKey?: boolean;
  altKey?: boolean;
  shiftKey?: boolean;
  targetTagName?: string;
  targetIsContentEditable?: boolean;
}

export type FullscreenShortcutAction = 'enter' | 'exit' | 'none';

const EDITABLE_TARGET_TAGS = new Set(['INPUT', 'TEXTAREA', 'SELECT', 'OPTION']);

export function resolveFullscreenShortcutAction(
  input: FullscreenShortcutKeyInput,
  isCurrentlyFullscreen: boolean,
  isBlockedByModal = false
): FullscreenShortcutAction {
  if (isBlockedByModal) return 'none';

  const normalizedKey = (input.key || '').trim();
  if (normalizedKey === 'Escape') {
    return isCurrentlyFullscreen ? 'exit' : 'none';
  }

  if (input.metaKey || input.ctrlKey || input.altKey || input.shiftKey) {
    return 'none';
  }

  const tag = (input.targetTagName || '').toUpperCase();
  if (input.targetIsContentEditable || EDITABLE_TARGET_TAGS.has(tag)) {
    return 'none';
  }

  if (normalizedKey === 'f' || normalizedKey === 'F') {
    return isCurrentlyFullscreen ? 'exit' : 'enter';
  }

  return 'none';
}

export function resolveWorkspaceFullscreenClasses(
  isFullscreen: boolean,
  normalClasses: string,
  fullscreenBgClass = 'bg-[#070B0E]'
): string {
  if (!isFullscreen) return normalClasses;
  return `fixed inset-0 z-[70] w-screen h-[100dvh] flex flex-col overflow-hidden pt-[max(0.25rem,env(safe-area-inset-top))] pb-[max(0px,env(safe-area-inset-bottom))] px-safe ${fullscreenBgClass}`;
}

export function computeStickyChromeBudgetPct(
  topChromePx: number,
  bottomChromePx: number,
  viewportHeightPx: number
): number {
  if (!Number.isFinite(viewportHeightPx) || viewportHeightPx <= 0) return 0;
  const totalChrome = Math.max(0, topChromePx) + Math.max(0, bottomChromePx);
  return Math.round((totalChrome / viewportHeightPx) * 1000) / 10;
}
