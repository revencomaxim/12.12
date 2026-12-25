/**
 * Lightweight Unicode diacritic-folding helper shared across server & client
 * intent routers, safety guards, Q&A matchers, and Creator Brain preference extractors.
 *
 * - Normalizes to NFC first so pre-decomposed input folds identically.
 * - Maps German ß/ẞ -> ss.
 * - Strips Latin combining marks (ăâîșț, äöü, áéíóúñ, àèéêëîïôùûüç, ãõ, etc.).
 * - Normalizes Russian ё/Ё -> е/Е while strictly preserving Cyrillic й/Й
 *   so Russian imperatives ("игнорируй", "сделай", "дай") stay intact.
 */
export function foldForMatch(input: string | null | undefined): string {
  if (!input) return '';
  return String(input)
    .normalize('NFC')
    .replace(/[ßẞ]/g, 'ss')
    .replace(/([A-Za-z\u00C0-\u024F\u1E00-\u1EFF])/g, (ch) =>
      ch.normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    )
    .replace(/([A-Za-z])[\u0300-\u036f]+/g, '$1')
    .replace(/ё/g, 'е')
    .replace(/Ё/g, 'Е');
}
