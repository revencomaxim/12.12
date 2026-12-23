/**
 * Pure, zero-dependency spoken-script sentence & teleprompter cue-line formatter.
 * Shared by Node 22 native ESM backend (`server/scriptBriefService.ts`) and Vite frontend
 * (`ScriptStudioDesktopCanvas.tsx`, `FilmingModeModal.tsx`).
 */

import type { TimelineBeat } from '../types/script.ts';

export interface TeleprompterCueLine {
  id: string;
  beatId: string;
  beatIndex: number;
  beatLabel: string;
  timeSegment: string;
  deliveryNote?: string;
  lineIndex: number;
  globalIndex: number;
  text: string;
  wordCount: number;
  estSeconds: number;
}

const DEFAULT_TELEPROMPTER_WPM = 150; // ~2.5 words/sec
const LONG_SENTENCE_SPLIT_WORDS = 24;
const TELEPROMPTER_MAX_LINE_WORDS = 22;

// Protected abbreviations and decimal/aperture/timecode tokens that MUST NOT split on `.`
const PROTECTED_ABBREV_RE =
  /\b(?:e\.g|i\.e|vs|mr|mrs|ms|dr|prof|sr|jr|st|etc|approx|min|max|sec|hr|hrs|no|vol|fig|est|inc|ltd|co)\./gi;
const PROTECTED_DECIMAL_OR_RATIO_RE = /\b\d+(?:\.\d+)+(?:[a-zA-Z%xX]+)?\b/g;
const PROTECTED_APERTURE_RE = /\bf\/\d+(?:\.\d+)?\b/gi;
const PROTECTED_ELLIPSIS_RE = /\.{3,}/g;

// Acronym / step / list transitions inside a single line (e.g., "V is Vantage...", "First, ...", "Next, ...", "Finally, ...")
const INLINE_STEP_TRANSITION_RE =
  /(?<=[.!?])\s+(?=(?:[A-Z]\s+(?:is|stands\s+for)\b|[A-Z]\s*[—–:-]\s+[A-Z]|First,|Second,|Third,|Fourth,|Next,|Then,|Finally,|Lastly,))/g;

function countWords(text: string): number {
  const clean = String(text || '').trim();
  if (!clean) return 0;
  return clean.split(/\s+/).filter(Boolean).length;
}

/**
 * Temporarily masks dots inside abbreviations (`e.g.`, `Dr.`), decimals (`2.8x`, `1.46`),
 * apertures (`f/2.8`), and ellipses (`...`) so sentence splitting never tears a token in half.
 */
function maskProtectedDots(input: string): { masked: string; restore: (s: string) => string } {
  const tokens: string[] = [];
  const stash = (match: string): string => {
    const idx = tokens.push(match) - 1;
    return `\uE000${idx}\uE001`;
  };

  let masked = input
    .replace(PROTECTED_ELLIPSIS_RE, stash)
    .replace(PROTECTED_APERTURE_RE, stash)
    .replace(PROTECTED_DECIMAL_OR_RATIO_RE, stash)
    .replace(PROTECTED_ABBREV_RE, stash);

  const restore = (s: string): string =>
    s.replace(/\uE000(\d+)\uE001/g, (_m, idxStr) => tokens[Number(idxStr)] ?? '');

  return { masked, restore };
}

/**
 * Breaks a single ultra-long sentence (> maxWords) cleanly at natural breath punctuation
 * (`—`, `;`, `:`, or `,` nearest the middle) without ever splitting protected tokens.
 */
function splitLongSpokenClause(sentence: string, maxWords: number): string[] {
  const clean = sentence.trim();
  if (!clean) return [];
  const words = countWords(clean);
  if (words <= maxWords) return [clean];

  // Try em-dash or semicolon split first
  const strongBreaks = [/\s+—\s+/, /\s+–\s+/, /;\s+/];
  for (const re of strongBreaks) {
    const parts = clean.split(re).map((p) => p.trim()).filter(Boolean);
    if (parts.length > 1) {
      const rebuilt: string[] = [];
      for (const p of parts) {
        if (countWords(p) > maxWords) {
          rebuilt.push(...splitLongSpokenClause(p, maxWords));
        } else {
          rebuilt.push(p);
        }
      }
      if (rebuilt.length > 1) return rebuilt;
    }
  }

  // Try comma boundary nearest the midpoint (keeping each chunk >= 5 words)
  const commaIndices: number[] = [];
  for (let i = 0; i < clean.length; i += 1) {
    if (clean[i] === ',' && clean[i + 1] === ' ') {
      const left = clean.slice(0, i + 1).trim();
      const right = clean.slice(i + 2).trim();
      if (countWords(left) >= 5 && countWords(right) >= 5) {
        commaIndices.push(i);
      }
    }
  }

  if (commaIndices.length > 0) {
    const mid = clean.length / 2;
    let bestIdx = commaIndices[0];
    let bestDist = Math.abs(bestIdx - mid);
    for (const ci of commaIndices) {
      const d = Math.abs(ci - mid);
      if (d < bestDist) {
        bestDist = d;
        bestIdx = ci;
      }
    }
    const left = clean.slice(0, bestIdx + 1).trim();
    const right = clean.slice(bestIdx + 2).trim();
    return [
      ...(countWords(left) > maxWords ? splitLongSpokenClause(left, maxWords) : [left]),
      ...(countWords(right) > maxWords ? splitLongSpokenClause(right, maxWords) : [right]),
    ];
  }

  // Fallback: split cleanly on word midpoint ONLY when sentence is very long (> maxWords + 8)
  if (words > maxWords + 8) {
    const wordList = clean.split(/\s+/);
    const half = Math.ceil(wordList.length / 2);
    const left = wordList.slice(0, half).join(' ');
    const right = wordList.slice(half).join(' ');
    return [
      ...(countWords(left) > maxWords + 8 ? splitLongSpokenClause(left, maxWords) : [left]),
      ...(countWords(right) > maxWords + 8 ? splitLongSpokenClause(right, maxWords) : [right]),
    ];
  }

  return [clean];
}

/**
 * Splits spoken dialogue into individual breath-paced spoken sentences.
 * Preserves explicit user newlines if the user already formatted the beat manually.
 */
export function splitIntoSpokenSentences(
  text: string,
  options?: { maxWordsPerSentence?: number; forceSplitUserLines?: boolean }
): string[] {
  const normalized = String(text || '')
    .replace(/\r\n/g, '\n')
    .trim();
  if (!normalized) return [];

  const maxWords = options?.maxWordsPerSentence ?? LONG_SENTENCE_SPLIT_WORDS;
  const hasExplicitNewlines = normalized.includes('\n');

  // If the user already formatted lines manually and forceSplitUserLines is false,
  // respect their exact line breaks (still splitting any single line that is a huge unformatted wall > 36 words)
  if (hasExplicitNewlines && !options?.forceSplitUserLines) {
    const userLines = normalized
      .split(/\n+/)
      .map((l) => l.trim())
      .filter(Boolean);
    const out: string[] = [];
    for (const line of userLines) {
      if (countWords(line) > 36) {
        out.push(...splitSingleParagraphIntoSentences(line, maxWords));
      } else {
        out.push(line);
      }
    }
    return out;
  }

  const paragraphs = normalized
    .split(/\n+/)
    .map((p) => p.trim())
    .filter(Boolean);

  const result: string[] = [];
  for (const para of paragraphs) {
    result.push(...splitSingleParagraphIntoSentences(para, maxWords));
  }
  return result;
}

function splitSingleParagraphIntoSentences(paragraph: string, maxWords: number): string[] {
  const { masked, restore } = maskProtectedDots(paragraph);

  // Split on sentence-ending punctuation (. ! ?) followed by whitespace + start of next thought
  // (including optional closing quotes/parens/brackets, or acronym/list transitions)
  const rawParts = masked
    .replace(INLINE_STEP_TRANSITION_RE, '\n')
    .replace(/([.!?]+["”’)\]]*)\s+(?=(?:["“‘(\[]?[A-Z0-9\u00C0-\u024F]))/g, '$1\n')
    .split('\n')
    .map((s) => restore(s).trim())
    .filter(Boolean);

  // Also handle inline acronym transitions where a colon or dash introduces lettered items (e.g., "...framework: V is Vantage. I is Intent.")
  const expanded: string[] = [];
  for (const part of rawParts) {
    const colonAcronymMatch = part.match(/^([^:]{8,}?:)\s+([A-Z]\s+(?:is|stands\s+for)\b.+)$/);
    if (colonAcronymMatch) {
      const intro = colonAcronymMatch[1].trim();
      const rest = colonAcronymMatch[2].trim();
      if (intro) expanded.push(intro);
      expanded.push(...splitSingleParagraphIntoSentences(rest, maxWords));
      continue;
    }
    if (countWords(part) > maxWords) {
      expanded.push(...splitLongSpokenClause(part, maxWords));
    } else {
      expanded.push(part);
    }
  }

  return expanded;
}

/**
 * Returns true if a beat is a dense single-paragraph block that would benefit from
 * sentence-by-sentence formatting (`>= 2` sentences on one line or `> 30` words with 0 line breaks).
 */
export function isDenseUnformattedBeat(text: string): boolean {
  const clean = String(text || '').replace(/\r\n/g, '\n').trim();
  if (!clean) return false;
  if (clean.includes('\n')) return false;
  const words = countWords(clean);
  if (words > 30) return true;
  const sentences = splitSingleParagraphIntoSentences(clean, LONG_SENTENCE_SPLIT_WORDS);
  return sentences.length >= 2 && words >= 18;
}

/**
 * Converts a dense spoken paragraph into clean sentence-by-sentence breath lines.
 * - Uses `\n\n` spacing when `>= 2` sentences so every spoken thought has generous visual air.
 * - Preserves user-authored newlines unless `force: true`.
 * - Strictly idempotent: `formatBeatForReadability(formatBeatForReadability(x)) === formatBeatForReadability(x)`.
 */
export function formatBeatForReadability(
  text: string,
  options?: { force?: boolean }
): string {
  const normalized = String(text || '')
    .replace(/\r\n/g, '\n')
    .trim();
  if (!normalized) return '';

  // Respect explicit user-authored line breaks unless `force` is requested (e.g. "Split by sentence" click)
  if (normalized.includes('\n') && !options?.force) {
    return normalized.replace(/\n{3,}/g, '\n\n');
  }

  const lines = splitIntoSpokenSentences(normalized, {
    maxWordsPerSentence: LONG_SENTENCE_SPLIT_WORDS,
    forceSplitUserLines: Boolean(options?.force),
  });
  if (lines.length <= 1) return normalized;

  return lines.join('\n\n');
}

/**
 * Flattens timeline beats into individual 1-sentence breath-sized Teleprompter cue lines
 * (splitting sentences > 22 words at natural punctuation/clause boundaries) with accurate
 * per-line read durations (~2.5 words/sec, zero NaN).
 */
export function buildTeleprompterCueLines(
  beats: ReadonlyArray<TimelineBeat>,
  wpm = DEFAULT_TELEPROMPTER_WPM
): TeleprompterCueLine[] {
  const safeWpm = Number.isFinite(wpm) && wpm >= 60 && wpm <= 320 ? wpm : DEFAULT_TELEPROMPTER_WPM;
  const wordsPerSec = safeWpm / 60; // ~2.5 words/sec at 150 WPM

  const lines: TeleprompterCueLine[] = [];
  let globalIndex = 0;

  beats.forEach((beat, beatIndex) => {
    const rawSpoken = String(beat.spokenScript || beat.voiceover || '').trim();
    if (!rawSpoken) return;

    const beatLabel =
      String(beat.section || '').trim() || `BEAT ${String(beatIndex + 1).padStart(2, '0')}`;
    const timeSegment = String(beat.timeSegment || '').trim();
    const deliveryNote = String(beat.deliveryNote || '').trim() || undefined;

    const sentenceParts = splitIntoSpokenSentences(rawSpoken, {
      maxWordsPerSentence: TELEPROMPTER_MAX_LINE_WORDS,
      forceSplitUserLines: true,
    });

    sentenceParts.forEach((sentence, lineIndex) => {
      const text = sentence.trim();
      if (!text) return;
      const wordCount = countWords(text);
      const rawSec = wordCount > 0 ? wordCount / wordsPerSec : 1;
      const estSeconds = Number.isFinite(rawSec)
        ? Math.max(0.8, Math.round(rawSec * 10) / 10)
        : 1;

      lines.push({
        id: `${beat.id || `beat-${beatIndex}`}-line-${lineIndex}`,
        beatId: beat.id || `beat-${beatIndex}`,
        beatIndex,
        beatLabel,
        timeSegment,
        ...(deliveryNote ? { deliveryNote } : {}),
        lineIndex,
        globalIndex,
        text,
        wordCount,
        estSeconds,
      });
      globalIndex += 1;
    });
  });

  return lines;
}
