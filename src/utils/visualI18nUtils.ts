/**
 * Unicode-safe Visual Studio, Carousel, Storyboard & Export i18n helpers.
 * - Preserves Cyrillic (Russian) & Latin-Extended (Romanian, German, French, Spanish, Italian, Portuguese)
 *   characters in exported filenames without collapsing to empty strings (`.png` / `-slide.png`).
 * - Appends Cyrillic- and Latin-Extended-safe font fallbacks for Canvas & SVG overlays so glyphs
 *   never render as tofu boxes.
 * - Provides Unicode-aware word counting (`\p{L}\p{N}`) and long-word-safe canvas text wrapping.
 */

export type VisualFontCategory = 'sans' | 'serif' | 'mono' | 'script';

const CYRILLIC_SAFE_SANS_FALLBACK =
  '"Inter", "Noto Sans", system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif';
const CYRILLIC_SAFE_SERIF_FALLBACK =
  '"Playfair Display", "Noto Serif", Georgia, "Times New Roman", serif';
const CYRILLIC_SAFE_MONO_FALLBACK =
  '"JetBrains Mono", ui-monospace, "SFMono-Regular", Menlo, Consolas, "Liberation Mono", monospace';
const CYRILLIC_SAFE_SCRIPT_FALLBACK =
  '"Caveat", "Marck Script", "Segoe Script", "Noto Serif", cursive, serif';

const SERIF_HINTS = new Set([
  'Playfair Display',
  'Cormorant Garamond',
  'Fraunces',
  'Instrument Serif',
  'DM Serif Display',
  'Lora',
  'Merriweather',
  'Bodoni Moda',
  'Libre Baskerville',
  'Cinzel',
  'Georgia',
]);

const SCRIPT_HINTS = new Set([
  'Caveat',
  'Dancing Script',
  'Pacifico',
  'Satisfy',
  'Great Vibes',
  'Sacramento',
  'Marck Script',
]);

const MONO_HINTS = new Set([
  'JetBrains Mono',
  'Space Mono',
  'IBM Plex Mono',
  'Fira Code',
  'Roboto Mono',
  'Source Code Pro',
  'monospace',
  'ui-monospace',
]);

export function inferVisualFontCategory(fontFamily: string): VisualFontCategory {
  const clean = String(fontFamily || '').trim().replace(/^["']|["']$/g, '');
  if (!clean) return 'sans';
  if (MONO_HINTS.has(clean) || /mono/i.test(clean)) return 'mono';
  if (SCRIPT_HINTS.has(clean) || /script|hand|caveat|cursive/i.test(clean)) return 'script';
  if (SERIF_HINTS.has(clean) || /serif|garamond|playfair|fraunces|lora/i.test(clean)) return 'serif';
  return 'sans';
}

/**
 * Returns a CSS / Canvas font-family stack with guaranteed Cyrillic & Latin-Extended fallbacks.
 */
export function buildUnicodeSafeFontStack(
  primaryFont: string,
  category?: VisualFontCategory
): string {
  const clean = String(primaryFont || '').trim().replace(/^["']|["']$/g, '');
  const resolvedCategory = category ?? inferVisualFontCategory(clean);
  const fallback =
    resolvedCategory === 'mono'
      ? CYRILLIC_SAFE_MONO_FALLBACK
      : resolvedCategory === 'serif'
        ? CYRILLIC_SAFE_SERIF_FALLBACK
        : resolvedCategory === 'script'
          ? CYRILLIC_SAFE_SCRIPT_FALLBACK
          : CYRILLIC_SAFE_SANS_FALLBACK;

  if (!clean || /^(sans-serif|serif|monospace|cursive|system-ui)$/i.test(clean)) {
    return fallback;
  }
  return `"${clean}", ${fallback}`;
}

/**
 * Builds a Canvas `ctx.font` string with Cyrillic & Latin-Extended safe fallbacks.
 */
export function buildUnicodeSafeCanvasFont(
  family: string,
  sizePx: number,
  weight: number | 'bold' | 'normal' = 600,
  italic = false,
  category?: VisualFontCategory
): string {
  const style = italic ? 'italic ' : '';
  const safeSize = Math.max(6, Math.round(Number.isFinite(sizePx) ? sizePx : 14));
  return `${style}${weight} ${safeSize}px ${buildUnicodeSafeFontStack(family, category)}`;
}

/**
 * Sanitizes a user title/topic into a safe, non-empty download filename stem while
 * preserving Cyrillic (Russian) and Latin-Extended (Romanian, German, French, etc.) letters.
 * Never collapses to an empty string or leading punctuation like `".png"` or `"-slide.png"`.
 */
export function sanitizeDownloadFilename(
  rawTitle: string | null | undefined,
  fallback = 'youtumax-export',
  maxLength = 48,
  separator: '-' | '_' = '-'
): string {
  const raw = String(rawTitle || '').normalize('NFC').trim();
  const sepEsc = separator === '_' ? '_' : '-';
  // Strip any accidental extension only if caller passed bare title with trailing dots
  const cleaned = raw
    .replace(/[\\/:*?"<>|\u0000-\u001F]/g, separator)
    .replace(/[^\p{L}\p{N}]+/gu, separator)
    .replace(new RegExp(`^${sepEsc}+|${sepEsc}+$`, 'g'), '')
    .slice(0, Math.max(8, maxLength))
    .replace(new RegExp(`${sepEsc}+$`, 'g'), '');

  if (cleaned && /[\p{L}\p{N}]/u.test(cleaned)) {
    return cleaned.toLowerCase();
  }
  const safeFallback = String(fallback || 'youtumax-export')
    .normalize('NFC')
    .replace(/[^\p{L}\p{N}_-]+/gu, separator)
    .replace(new RegExp(`^${sepEsc}+|${sepEsc}+$`, 'g'), '');
  return safeFallback || 'youtumax-export';
}

/**
 * Unicode-aware word counter supporting Cyrillic, Romanian/German diacritics, and numbers.
 */
export function countUnicodeWords(text: string | null | undefined): number {
  const raw = String(text || '').trim();
  if (!raw) return 0;
  const matches = raw.match(/[\p{L}\p{N}]+(?:['’\-][\p{L}\p{N}]+)*/gu);
  return matches ? matches.length : 0;
}

/**
 * Splits an oversized single token (such as a long German compound word or Cyrillic word)
 * into pieces that fit within `maxWidth` using the caller's width measurement function.
 */
export function splitOversizedTokenForCanvas(
  token: string,
  maxWidth: number,
  measureWidth: (text: string) => number
): string[] {
  if (!token || maxWidth <= 0 || measureWidth(token) <= maxWidth) {
    return token ? [token] : [];
  }
  const chars = Array.from(token);
  const chunks: string[] = [];
  let buf = '';
  for (const ch of chars) {
    const next = buf + ch;
    if (buf && measureWidth(next) > maxWidth) {
      chunks.push(buf);
      buf = ch;
    } else {
      buf = next;
    }
  }
  if (buf) chunks.push(buf);
  return chunks;
}

/**
 * Unicode-safe text wrapper for Canvas/SVG overlays that also gracefully breaks
 * extra-long German compound words or Cyrillic tokens instead of overflowing.
 */
export function wrapUnicodeCanvasLines(
  text: string | null | undefined,
  maxWidth: number,
  measureWidth: (s: string) => number,
  maxLines?: number
): string[] {
  const normalized = String(text || '').normalize('NFC').trim();
  if (!normalized) return [];

  const paragraphs = normalized.split(/\r?\n/);
  const lines: string[] = [];

  for (const para of paragraphs) {
    const words = para.trim().split(/\s+/).filter(Boolean);
    if (words.length === 0) {
      if (paragraphs.length > 1) lines.push('');
      continue;
    }

    let current = '';
    for (const rawWord of words) {
      const pieces =
        measureWidth(rawWord) > maxWidth
          ? splitOversizedTokenForCanvas(rawWord, maxWidth, measureWidth)
          : [rawWord];

      for (const piece of pieces) {
        if (!current) {
          current = piece;
          continue;
        }
        const candidate = `${current} ${piece}`;
        if (measureWidth(candidate) <= maxWidth) {
          current = candidate;
        } else {
          lines.push(current);
          current = piece;
          if (maxLines && lines.length >= maxLines) break;
        }
      }
      if (maxLines && lines.length >= maxLines) break;
    }

    if (current && (!maxLines || lines.length < maxLines)) {
      lines.push(current);
    }
    if (maxLines && lines.length >= maxLines) break;
  }

  if (maxLines && lines.length > maxLines) {
    return lines.slice(0, maxLines);
  }
  return lines;
}
