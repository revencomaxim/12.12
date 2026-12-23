import { getUiLanguageMeta, normalizeUiLanguage, type UiLanguage } from './supportedLanguages.ts';

/**
 * Returns the canonical BCP-47 locale tag for Intl.* formatters (e.g. `en-US`, `de-DE`, `ru-RU`).
 */
export function getIntlLocale(lang: UiLanguage | string): string {
  return getUiLanguageMeta(normalizeUiLanguage(lang)).bcp47;
}

function toTimestampMs(input: Date | number | string): number {
  if (input instanceof Date) return input.getTime();
  if (typeof input === 'number') return input;
  return Date.parse(input);
}

/**
 * Native `Intl.RelativeTimeFormat` wrapper (0 external dependencies).
 * Replaces hardcoded English `"Xm ago"` strings cleanly across all 8 launch languages.
 */
export function formatRelativeTime(
  input: Date | number | string,
  lang: UiLanguage | string,
  nowMs: number = Date.now()
): string {
  const targetMs = toTimestampMs(input);
  if (!Number.isFinite(targetMs)) return '';

  const bcp47 = getUiLanguageMeta(normalizeUiLanguage(lang)).bcp47;
  const diffSec = Math.round((targetMs - nowMs) / 1000);
  const absSec = Math.abs(diffSec);

  const rtf = new Intl.RelativeTimeFormat(bcp47, { numeric: 'auto', style: 'short' });
  if (absSec < 60) {
    return rtf.format(diffSec, 'second');
  }
  const diffMin = Math.round(diffSec / 60);
  if (Math.abs(diffMin) < 60) {
    return rtf.format(diffMin, 'minute');
  }
  const diffHour = Math.round(diffMin / 60);
  if (Math.abs(diffHour) < 24) {
    return rtf.format(diffHour, 'hour');
  }
  const diffDay = Math.round(diffHour / 24);
  if (Math.abs(diffDay) < 30) {
    return rtf.format(diffDay, 'day');
  }
  const diffMonth = Math.round(diffDay / 30);
  if (Math.abs(diffMonth) < 12) {
    return rtf.format(diffMonth, 'month');
  }
  const diffYear = Math.round(diffDay / 365);
  return rtf.format(diffYear, 'year');
}

/**
 * Native `Intl.DateTimeFormat` short date label (e.g. `Dec 23`, `23. Dez.`, `23 дек.`).
 */
export function formatShortDate(
  input: Date | number | string,
  lang: UiLanguage | string
): string {
  const targetMs = toTimestampMs(input);
  if (!Number.isFinite(targetMs)) return '';
  const bcp47 = getUiLanguageMeta(normalizeUiLanguage(lang)).bcp47;
  return new Intl.DateTimeFormat(bcp47, { month: 'short', day: 'numeric' }).format(
    new Date(targetMs)
  );
}

/**
 * Native `Intl.NumberFormat` standard number formatter (e.g. `1,250`, `1.250`, `1 250`).
 */
export function formatNumber(
  value: number,
  lang: UiLanguage | string,
  options?: Intl.NumberFormatOptions
): string {
  if (!Number.isFinite(value)) return '0';
  const bcp47 = getUiLanguageMeta(normalizeUiLanguage(lang)).bcp47;
  return new Intl.NumberFormat(bcp47, options).format(value);
}

/**
 * Native `Intl.NumberFormat` compact number formatter (e.g. `12.4K`, `1,2 Mio.`, `12,4 тыс.`).
 */
export function formatCompactNumber(
  value: number,
  lang: UiLanguage | string
): string {
  if (!Number.isFinite(value)) return '0';
  const bcp47 = getUiLanguageMeta(normalizeUiLanguage(lang)).bcp47;
  return new Intl.NumberFormat(bcp47, {
    notation: 'compact',
    maximumFractionDigits: 1,
  }).format(value);
}

const weekdayCache = new Map<string, string[]>();

/**
 * Computes Mon..Sun short weekday labels via `Intl.DateTimeFormat` (0 static tables).
 */
export function getLocalizedWeekdays(lang: UiLanguage | string): string[] {
  const bcp47 = getUiLanguageMeta(normalizeUiLanguage(lang)).bcp47;
  const cached = weekdayCache.get(bcp47);
  if (cached) return cached;

  const fmt = new Intl.DateTimeFormat(bcp47, { weekday: 'short', timeZone: 'UTC' });
  // 2024-01-01 was a Monday
  const days: string[] = [];
  for (let offset = 0; offset < 7; offset += 1) {
    const d = new Date(Date.UTC(2024, 0, 1 + offset));
    days.push(fmt.format(d));
  }
  weekdayCache.set(bcp47, days);
  return days;
}
