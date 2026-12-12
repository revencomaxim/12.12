/**
 * Pure height calculation for auto-expanding textareas so typing long content
 * wraps and grows vertically instead of scrolling horizontally off-screen.
 */
export function computeAutoResizeHeight(params: {
  scrollHeight: number;
  minHeight?: number;
  maxHeight?: number;
}): { heightPx: number; overflowY: 'hidden' | 'auto' } {
  const minHeight = Math.max(20, Math.round(params.minHeight ?? 38));
  const maxHeight = Math.max(minHeight, Math.round(params.maxHeight ?? 320));
  const rawScroll = Number.isFinite(params.scrollHeight) ? Math.ceil(params.scrollHeight) : minHeight;
  const clamped = Math.min(maxHeight, Math.max(minHeight, rawScroll));
  return {
    heightPx: clamped,
    overflowY: rawScroll > maxHeight ? 'auto' : 'hidden',
  };
}
