import type { VisualKitSummary } from '../../components/visual-studio/types';
import { hasMultiClipSegments, type RoughCutSegment } from './audioSilenceAnalyzer';

export type CaptionStylePreset = 'dna_clean' | 'high_contrast_pill' | 'minimal_cinema';
export type CaptionPlacement = 'center' | 'lower_third';
export type CaptionAnimationStyle = 'pop' | 'slide_up' | 'karaoke_glow' | 'none';

export interface CaptionWordTiming {
  word: string;
  startSec: number;
  endSec: number;
}

export interface CaptionCue {
  id: string;
  clipId?: string;
  startSec: number;
  endSec: number;
  text: string;
  words?: CaptionWordTiming[];
}

export interface CreatorDnaCaptionTheme {
  fontFamily: string;
  accentHex: string;
  fontPairingLabel: string;
}

export const CAPTION_STYLE_PRESETS: ReadonlyArray<{
  id: CaptionStylePreset;
  label: string;
  description: string;
}> = [
  {
    id: 'dna_clean',
    label: 'DNA Clean',
    description: 'Creator DNA font + brand accent keyword highlight with crisp dark shadow',
  },
  {
    id: 'high_contrast_pill',
    label: 'High-Contrast Pill',
    description: 'Bold pill backdrop with high-contrast text & active word accent pill',
  },
  {
    id: 'minimal_cinema',
    label: 'Minimal Cinema',
    description: 'Refined editorial lower-third subtitle look for talking-head storytelling',
  },
];

export const CAPTION_ANIMATION_STYLES: ReadonlyArray<{
  id: CaptionAnimationStyle;
  label: string;
  description: string;
}> = [
  {
    id: 'pop',
    label: 'Pop Bounce',
    description: 'Punchy active-word pop scale with snappy entrance',
  },
  {
    id: 'slide_up',
    label: 'Slide Up',
    description: 'Smooth upward editorial reveal on every caption cue',
  },
  {
    id: 'karaoke_glow',
    label: 'Karaoke Glow',
    description: 'Highlighted brand-accent halo on the spoken word',
  },
  {
    id: 'none',
    label: 'Static',
    description: 'Clean zero-motion subtitle presentation',
  },
];

export interface CaptionAnimationFrame {
  opacity: number;
  translateYPx: number;
  blockScale: number;
  activeWordScale: number;
  glowBlurPx: number;
}

/**
 * Deterministic motion math shared between the live React preview and the Canvas export compositor.
 */
export function computeCaptionAnimationFrame(
  cue: CaptionCue,
  timeSec: number,
  style: CaptionAnimationStyle = 'pop'
): CaptionAnimationFrame {
  if (style === 'none') {
    return { opacity: 1, translateYPx: 0, blockScale: 1, activeWordScale: 1, glowBlurPx: 0 };
  }
  const elapsed = Math.max(0, timeSec - cue.startSec);
  const introT = Math.min(1, elapsed / 0.14);
  const easeOut = 1 - Math.pow(1 - introT, 3);

  if (style === 'slide_up') {
    return {
      opacity: Math.max(0.2, easeOut),
      translateYPx: Math.round((1 - easeOut) * 14 * 10) / 10,
      blockScale: 1,
      activeWordScale: 1.04,
      glowBlurPx: 0,
    };
  }

  if (style === 'karaoke_glow') {
    return {
      opacity: Math.max(0.35, easeOut),
      translateYPx: 0,
      blockScale: 1,
      activeWordScale: 1.08,
      glowBlurPx: 14,
    };
  }

  // 'pop' — snappy micro-bounce entrance + active word scale pop
  const popScale = introT < 0.7 ? 0.92 + (introT / 0.7) * 0.12 : 1.04 - ((introT - 0.7) / 0.3) * 0.04;
  return {
    opacity: Math.max(0.3, easeOut),
    translateYPx: Math.round((1 - easeOut) * 5 * 10) / 10,
    blockScale: Math.round(popScale * 1000) / 1000,
    activeWordScale: 1.12,
    glowBlurPx: 0,
  };
}

function roundSec(sec: number): number {
  return Math.round(sec * 1000) / 1000;
}

function isValidHexColor(raw: unknown): raw is string {
  return typeof raw === 'string' && /^#[0-9a-fA-F]{6}$/.test(raw.trim());
}

/**
 * Resolves Creator DNA typography & brand accent color cleanly from `activePersonalization.visualKit`.
 */
export function resolveCreatorDnaCaptionTheme(
  visualKit?: VisualKitSummary | null
): CreatorDnaCaptionTheme {
  const accentHex = isValidHexColor(visualKit?.primaryAccentHex)
    ? visualKit!.primaryAccentHex!.trim().toUpperCase()
    : '#38bdf8';

  const rawFont = String(visualKit?.fontPairingId || '').toLowerCase();
  if (rawFont.includes('editorial') || rawFont.includes('serif') || rawFont.includes('luxury')) {
    return {
      fontFamily: 'Georgia, "Times New Roman", serif',
      accentHex,
      fontPairingLabel: 'Editorial Serif',
    };
  }
  if (rawFont.includes('mono') || rawFont.includes('tech') || rawFont.includes('code')) {
    return {
      fontFamily: '"JetBrains Mono", ui-monospace, SFMono-Regular, monospace',
      accentHex,
      fontPairingLabel: 'Tech Mono',
    };
  }
  return {
    fontFamily: '"Inter", system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
    accentHex,
    fontPairingLabel: 'Creator Sans',
  };
}

/**
 * Chunks a phrase into crisp 2–5 word caption cues evenly spaced across `[startSec, endSec]`.
 */
export function chunkTextIntoTimedCaptionCues(
  text: string,
  startSec: number,
  endSec: number,
  idPrefix = 'cue',
  maxWordsPerCue = 4
): CaptionCue[] {
  const words = String(text || '')
    .replace(/\s+/g, ' ')
    .trim()
    .split(' ')
    .filter(Boolean);

  if (words.length === 0 || endSec <= startSec) return [];

  const totalDur = Math.max(0.2, endSec - startSec);
  const safeMax = Math.max(2, Math.min(5, maxWordsPerCue));
  const groups: string[][] = [];
  for (let i = 0; i < words.length; i += safeMax) {
    const chunk = words.slice(i, i + safeMax);
    // Avoid dangling 1-word final cue if previous group has room or can rebalance
    if (chunk.length === 1 && groups.length > 0 && groups[groups.length - 1].length >= 3) {
      const prev = groups[groups.length - 1];
      const moved = prev.pop()!;
      groups.push([moved, ...chunk]);
    } else if (chunk.length === 1 && groups.length > 0) {
      groups[groups.length - 1].push(chunk[0]);
    } else {
      groups.push(chunk);
    }
  }

  const totalWords = words.length;
  let wordCursor = 0;
  const cues: CaptionCue[] = [];

  for (let g = 0; g < groups.length; g += 1) {
    const groupWords = groups[g];
    const cueStart = roundSec(startSec + (wordCursor / totalWords) * totalDur);
    const nextCursor = wordCursor + groupWords.length;
    const cueEnd = roundSec(startSec + (nextCursor / totalWords) * totalDur);
    const cueDur = Math.max(0.08, cueEnd - cueStart);

    const timedWords: CaptionWordTiming[] = groupWords.map((w, wi) => ({
      word: w,
      startSec: roundSec(cueStart + (wi / groupWords.length) * cueDur),
      endSec: roundSec(cueStart + ((wi + 1) / groupWords.length) * cueDur),
    }));

    cues.push({
      id: `${idPrefix}-${g}`,
      startSec: cueStart,
      endSec: Math.max(cueStart + 0.08, cueEnd),
      text: groupWords.join(' '),
      words: timedWords,
    });
    wordCursor = nextCursor;
  }

  return cues;
}

/**
 * Deterministic fallback caption generator built strictly from kept speech segments
 * (and optional written script dialogue when local silence detection ran without AI transcript).
 */
export function generateFallbackCaptionCuesFromSegments(
  segments: RoughCutSegment[],
  fallbackScriptLines?: string[],
  allowPlaceholderTakes = false
): CaptionCue[] {
  const keptSpeech = [...(segments || [])]
    .filter((s) => s.enabled && s.endSec - s.startSec > 0.08)
    .sort((a, b) => a.startSec - b.startSec);

  if (keptSpeech.length === 0) return [];

  const cues: CaptionCue[] = [];
  let lineIdx = 0;

  for (let i = 0; i < keptSpeech.length; i += 1) {
    const seg = keptSpeech[i];
    let text = (seg.transcriptSnippet || '').trim();
    if (!text && Array.isArray(fallbackScriptLines) && fallbackScriptLines.length > 0) {
      text = String(fallbackScriptLines[lineIdx % fallbackScriptLines.length] || '').trim();
      lineIdx += 1;
    }
    if (!text && allowPlaceholderTakes) {
      text = `Take ${i + 1} (edit)`;
    }
    if (!text) continue;

    const segCues = chunkTextIntoTimedCaptionCues(
      text,
      seg.startSec,
      seg.endSec,
      `cap-${seg.id}`,
      4
    );
    cues.push(...segCues);
  }

  return cues;
}

/**
 * Remaps source-time CaptionCues onto the continuous gapless edited timeline `[0 .. editedDurationSec]`,
 * cleanly dropping any cues that fall inside cut/disabled segments and trimming partial overlaps.
 */
export function remapCaptionCuesToEditedTimeline(
  cues: CaptionCue[],
  segments: RoughCutSegment[]
): CaptionCue[] {
  const isMultiClip = hasMultiClipSegments(segments);
  const kept = (isMultiClip ? [...(segments || [])] : [...(segments || [])].sort((a, b) => a.startSec - b.startSec))
    .filter((s) => s.enabled && s.endSec > s.startSec);

  if (kept.length === 0 || !Array.isArray(cues) || cues.length === 0) {
    return [];
  }

  const intervals: Array<{ clipId?: string; srcStart: number; srcEnd: number; outStart: number }> = [];
  let cursor = 0;
  for (const seg of kept) {
    intervals.push({
      clipId: seg.clipId,
      srcStart: seg.startSec,
      srcEnd: seg.endSec,
      outStart: cursor,
    });
    cursor += seg.endSec - seg.startSec;
  }

  const orderedCues = [...cues]
    .filter((c) => c && c.text && c.endSec > c.startSec);
  if (!isMultiClip) {
    orderedCues.sort((a, b) => a.startSec - b.startSec);
  }

  const mapped: CaptionCue[] = [];

  for (const cue of orderedCues) {
    // Find kept segment with largest temporal overlap (cues inside cut gaps have 0 overlap and drop cleanly)
    let bestInterval: (typeof intervals)[number] | null = null;
    let bestOverlap = 0;

    for (const iv of intervals) {
      if (cue.clipId && iv.clipId && cue.clipId !== iv.clipId) {
        continue;
      }
      const ovStart = Math.max(cue.startSec, iv.srcStart);
      const ovEnd = Math.min(cue.endSec, iv.srcEnd);
      const ov = ovEnd - ovStart;
      if (ov > bestOverlap) {
        bestOverlap = ov;
        bestInterval = iv;
      }
    }

    if (!bestInterval || bestOverlap <= 0.04) {
      continue;
    }

    const clippedStart = Math.max(cue.startSec, bestInterval.srcStart);
    const clippedEnd = Math.min(cue.endSec, bestInterval.srcEnd);
    const outStart = roundSec(bestInterval.outStart + (clippedStart - bestInterval.srcStart));
    const outEnd = roundSec(bestInterval.outStart + (clippedEnd - bestInterval.srcStart));
    if (outEnd <= outStart) continue;

    const words = Array.isArray(cue.words)
      ? cue.words
          .filter((w) => w.endSec > bestInterval!.srcStart && w.startSec < bestInterval!.srcEnd)
          .map((w) => {
            const ws = Math.max(w.startSec, bestInterval!.srcStart);
            const we = Math.min(w.endSec, bestInterval!.srcEnd);
            return {
              word: w.word,
              startSec: roundSec(bestInterval!.outStart + (ws - bestInterval!.srcStart)),
              endSec: roundSec(bestInterval!.outStart + (we - bestInterval!.srcStart)),
            };
          })
      : undefined;

    mapped.push({
      id: cue.id,
      startSec: outStart,
      endSec: outEnd,
      text: cue.text.trim(),
      ...(words && words.length > 0 ? { words } : {}),
    });
  }

  return mapped;
}

/**
 * Finds the active cue at a given source or edited timeline timestamp along with active word index.
 */
export function findActiveCaptionCueAtTime(
  cues: CaptionCue[],
  timeSec: number
): { cue: CaptionCue; activeWordIndex: number } | null {
  if (!Array.isArray(cues) || cues.length === 0 || !Number.isFinite(timeSec)) {
    return null;
  }
  const cue = cues.find((c) => timeSec >= c.startSec - 0.02 && timeSec <= c.endSec + 0.02);
  if (!cue) return null;

  if (Array.isArray(cue.words) && cue.words.length > 0) {
    const idx = cue.words.findIndex((w) => timeSec >= w.startSec - 0.02 && timeSec <= w.endSec + 0.02);
    if (idx >= 0) return { cue, activeWordIndex: idx };
  }

  const wordCount = Math.max(1, cue.text.trim().split(/\s+/).length);
  const ratio = Math.max(
    0,
    Math.min(0.999, (timeSec - cue.startSec) / Math.max(0.05, cue.endSec - cue.startSec))
  );
  return {
    cue,
    activeWordIndex: Math.floor(ratio * wordCount),
  };
}

export function formatSrtTimestamp(seconds: number): string {
  const safeMs = Math.max(0, Math.round((Number.isFinite(seconds) ? seconds : 0) * 1000));
  const hours = Math.floor(safeMs / 3_600_000);
  const mins = Math.floor((safeMs % 3_600_000) / 60_000);
  const secs = Math.floor((safeMs % 60_000) / 1000);
  const ms = safeMs % 1000;
  return `${String(hours).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')},${String(ms).padStart(3, '0')}`;
}

/**
 * Generates standard SubRip `.SRT` caption text using already-edited timeline cues.
 */
export function exportSrt(editedCues: CaptionCue[]): string {
  const valid = (editedCues || [])
    .filter((c) => c && c.text.trim() && c.endSec > c.startSec)
    .sort((a, b) => a.startSec - b.startSec);

  if (valid.length === 0) return '';

  return (
    valid
      .map(
        (cue, idx) =>
          `${idx + 1}\n${formatSrtTimestamp(cue.startSec)} --> ${formatSrtTimestamp(cue.endSec)}\n${cue.text.trim()}`
      )
      .join('\n\n') + '\n'
  );
}

export function downloadSrtFile(srtText: string, rawTitle: string): void {
  if (typeof document === 'undefined' || typeof Blob === 'undefined' || !srtText) return;
  const slug =
    String(rawTitle || 'captions')
      .replace(/\.[^/.]+$/, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 48) || 'captions';

  const blob = new Blob([srtText], { type: 'application/x-subrip;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `${slug}.srt`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
}
