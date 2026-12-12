/**
 * Shared canonical niche_key normalizer used identically by
 * POST /api/reels/scout-niche, GET /api/reels/feed, and the Reels UI.
 *
 * Examples:
 * - "Cinematic Filmmaking & Color Grading" -> "cinematic_filmmaking_color_grading"
 * - "AI / SaaS Founders!" -> "ai_saas_founders"
 */
export function normalizeNicheKey(label: string | null | undefined): string {
  const raw = String(label || '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/&/g, ' ')
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .replace(/_+/g, '_');
  return raw.slice(0, 64);
}

/**
 * Unions and deduplicates tag/keyword arrays case-insensitively.
 * When `priorityFirst` is provided, guarantees it is always placed at index 0.
 */
export function unionDedupeTags(
  existing?: readonly string[] | null,
  incoming?: readonly string[] | null,
  priorityFirst?: string | null
): string[] {
  const seen = new Set<string>();
  const out: string[] = [];

  const pushTag = (raw: unknown) => {
    if (typeof raw !== 'string') return;
    const trimmed = raw.trim().replace(/^#+/, '').trim();
    if (!trimmed) return;
    const lowered = trimmed.toLowerCase();
    if (seen.has(lowered)) return;
    seen.add(lowered);
    out.push(lowered);
  };

  if (priorityFirst) {
    pushTag(priorityFirst);
  }
  if (Array.isArray(existing)) {
    for (const tag of existing) pushTag(tag);
  }
  if (Array.isArray(incoming)) {
    for (const tag of incoming) pushTag(tag);
  }

  return out;
}
