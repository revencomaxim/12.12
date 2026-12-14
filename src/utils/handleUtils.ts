/**
 * Canonical social handle utilities.
 * Prevents `@@handle` duplication across Onboarding, Creator DNA, Visual Kit,
 * Brainstorm, AI Agent, and Carousels.
 */

const PLACEHOLDER_HANDLES = new Set([
  'creator',
  'yourhandle',
  'handle',
  'username',
  'alex.films',
]);

/**
 * Extracts a clean username without any leading `@` characters.
 * Accepts `@handle`, `@@handle`, `handle`, or full Instagram/TikTok/YouTube URLs.
 */
export function stripLeadingAt(raw: string | null | undefined): string {
  if (typeof raw !== 'string') return '';
  const trimmed = raw.trim();
  if (!trimmed) return '';

  // Handle full profile URLs like https://instagram.com/hearthandcrumb.clara/
  const urlMatch = trimmed.match(
    /(?:instagram\.com|instagr\.am|tiktok\.com|youtube\.com)\/(?:@)?([a-zA-Z0-9._-]{1,64})/i
  );
  if (urlMatch && urlMatch[1]) {
    const seg = urlMatch[1].replace(/^@+/, '').trim();
    if (
      seg &&
      !['p', 'reel', 'reels', 'stories', 'explore', 'accounts', 'tv', 'channel', 'watch'].includes(
        seg.toLowerCase()
      )
    ) {
      return seg.replace(/[^a-zA-Z0-9._-]/g, '').slice(0, 64);
    }
  }

  // Strip one or more leading @ symbols and surrounding whitespace
  const withoutAt = trimmed.replace(/^[\s@]+/, '').replace(/\/+$/, '').trim();
  if (!withoutAt) return '';

  // Keep only the first whitespace-delimited token if user pasted extra text
  const token = withoutAt.split(/\s+/)[0] || '';
  return token.replace(/^@+/, '').replace(/[^a-zA-Z0-9._-]/g, '').slice(0, 64);
}

/**
 * Normalizes any handle input to a single-`@` prefixed handle (`@username`),
 * or returns `""` if empty. Guarantees `@@` can never be emitted.
 */
export function normalizeHandle(raw: string | null | undefined): string {
  const clean = stripLeadingAt(raw);
  return clean ? `@${clean}` : '';
}

/**
 * Formats a handle for UI display with a guaranteed single `@` prefix,
 * falling back to `fallback` (default `""`) when empty.
 */
export function formatHandle(raw: string | null | undefined, fallback = ''): string {
  const normalized = normalizeHandle(raw);
  return normalized || fallback;
}

/**
 * Returns true if the handle is empty or a known placeholder (`@yourhandle`, `@creator`, etc.).
 */
export function isPlaceholderSocialHandle(raw: string | null | undefined): boolean {
  const clean = stripLeadingAt(raw).toLowerCase();
  return !clean || PLACEHOLDER_HANDLES.has(clean);
}
