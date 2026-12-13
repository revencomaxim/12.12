/**
 * Display-only Markdown formatting utilities.
 *
 * Strips raw Markdown syntax from rendered headings, previews, dropdown options,
 * and accessibility labels without ever mutating stored user notes or tasks.
 */

function normalizeLineEndingsAndMedia(raw: string): string {
  return raw
    .replace(/\r\n?/g, '\n')
    .replace(/```[^\n]*\n?([\s\S]*?)```/g, '$1')
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1');
}

function stripInlineMarkdownSyntax(line: string): string {
  return line
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\*\*\*([\s\S]*?)\*\*\*/g, '$1')
    .replace(/___([\s\S]*?)___/g, '$1')
    .replace(/\*\*([\s\S]*?)\*\*/g, '$1')
    .replace(/__([\s\S]*?)__/g, '$1')
    .replace(/~~([\s\S]*?)~~/g, '$1')
    .replace(/(^|[^\w])\*([^*\n]+)\*(?!\w)/g, '$1$2')
    .replace(/(^|[^\w])_([^_\n]+)_(?!\w)/g, '$1$2')
    .replace(/(?:^|\s)#{1,6}(?=\s|$)/g, ' ')
    .replace(/[`*_~]+/g, (token) => (token.length >= 2 || token === '`' ? '' : token));
}

/**
 * Collapses Markdown into clean single-line plain text for titles, previews,
 * dropdown options, and aria-labels.
 */
export function stripMarkdownPlainText(input: unknown): string {
  if (typeof input !== 'string') return '';
  const cleaned = stripInlineMarkdownSyntax(
    normalizeLineEndingsAndMedia(input)
      .replace(/^\s{0,3}#{1,6}\s+/gm, '')
      .replace(/^\s*>\s?/gm, '')
      .replace(/^\s*[-*+•]\s+/gm, '')
      .replace(/^\s*\d+[.)]\s+/gm, '')
  )
    .replace(/\n+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return cleaned;
}

/**
 * Formats multi-line Markdown bodies for display-only note previews while
 * preserving paragraph breaks and turning raw `- ` / `* ` lists into clean `• ` bullets.
 */
export function stripMarkdownMultilineDisplay(input: unknown): string {
  if (typeof input !== 'string') return '';
  const prepared = normalizeLineEndingsAndMedia(input)
    .split('\n')
    .map((line) => {
      const strippedLine = line
        .replace(/^\s{0,3}#{1,6}\s+/, '')
        .replace(/^\s*>\s?/, '')
        .replace(/^\s*[-*+]\s+/, '• ');
      return stripInlineMarkdownSyntax(strippedLine).replace(/[ \t]+/g, ' ').trim();
    });

  return prepared
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}
