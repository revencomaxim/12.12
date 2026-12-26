import type { ProductionFormat, ScriptBlueprint, TimelineBeat } from '../types/script.ts';
import { translateFromActiveLanguage } from '../i18n/activeUiLanguageStore.ts';

export const DEFAULT_SHORTFORM_WPM = 150;
export const HARD_MAX_SHORTFORM_WPM = 180;

const UNICODE_SPOKEN_WORD_RE = /[\p{L}\p{N}]+(?:['’-][\p{L}\p{N}]+)*/gu;

/**
 * Counts spoken words across all timeline beats, ignoring empty whitespace and standalone punctuation.
 */
export function countSpokenWords(beats: TimelineBeat[]): number {
  return beats.reduce((total, beat) => {
    const cleaned = (beat.spokenScript || '')
      .replace(/["""'']/g, '')
      .trim();
    if (!cleaned) return total;
    const words = cleaned.match(UNICODE_SPOKEN_WORD_RE) || [];
    return total + words.length;
  }, 0);
}

/**
 * Estimates spoken duration in seconds for short-form creator delivery (~150 WPM, 140-160 WPM target range).
 */
export function estimateDurationSeconds(
  wordCount: number,
  wpm: number = DEFAULT_SHORTFORM_WPM
): number {
  if (wordCount <= 0 || wpm <= 0) return 0;
  return Math.round((wordCount / wpm) * 60);
}

export type BeatPaceCategory = 'empty' | 'slow' | 'on_pace' | 'fast';

/**
 * Deterministically classifies beat speaking pace strictly from `(words / durationSec) * 60`:
 * - `< 120` WPM -> `slow`
 * - `120–175` WPM -> `on_pace`
 * - `> 175` WPM -> `fast`
 */
export function computeBeatPaceCategory(
  wordCount: number,
  durationSeconds: number
): BeatPaceCategory {
  if (!Number.isFinite(wordCount) || wordCount <= 0 || !Number.isFinite(durationSeconds) || durationSeconds <= 0) {
    return 'empty';
  }
  const wpm = (wordCount / durationSeconds) * 60;
  if (wpm < 120) return 'slow';
  if (wpm > 175) return 'fast';
  return 'on_pace';
}

export function computeBeatDurationSeconds(
  beat: Pick<TimelineBeat, 'spokenScript' | 'voiceover' | 'timeSegment' | 'targetDurationSeconds'>,
  wpm: number = DEFAULT_SHORTFORM_WPM,
  options?: { isNonSpokenVisualFormat?: boolean; productionFormat?: ProductionFormat }
): number {
  const safeWpm = Math.max(80, Math.min(240, wpm || DEFAULT_SHORTFORM_WPM));
  const format = options?.productionFormat || 'talking_head';
  const isNonSpoken =
    options?.isNonSpokenVisualFormat ??
    (format === 'cinematic_visual' || format === 'text_over_broll' || format === 'custom_plan');
  const hasExplicitTarget =
    typeof beat.targetDurationSeconds === 'number' &&
    Number.isFinite(beat.targetDurationSeconds) &&
    beat.targetDurationSeconds >= 1;
  if (hasExplicitTarget) {
    return Math.max(1, Math.min(180, Math.round(beat.targetDurationSeconds!)));
  }
  if (isNonSpoken) {
    return parseBeatTimeRangeSeconds(beat.timeSegment, 4);
  }
  const spokenSource =
    format === 'voiceover_broll'
      ? beat.voiceover || beat.spokenScript || ''
      : beat.spokenScript || beat.voiceover || '';
  const cleaned = spokenSource.replace(/["""'']/g, '').trim();
  const words = cleaned ? (cleaned.match(UNICODE_SPOKEN_WORD_RE) || []).length : 0;
  if (words > 0) {
    return Math.max(1, Math.round((words / safeWpm) * 60));
  }
  return parseBeatTimeRangeSeconds(beat.timeSegment, 0);
}

/**
 * Single deterministic script total duration shared by Library cards, Script Studio Editor,
 * and pacing diagnostics: ALWAYS equals the exact sum of individual beat durations.
 */
export function computeScriptTotalDurationSeconds(
  script: Pick<ScriptBlueprint, 'timeline' | 'productionFormat' | 'targetDurationSeconds' | 'targetLength'> | null | undefined,
  wpm: number = DEFAULT_SHORTFORM_WPM
): number {
  if (!script) return 0;
  const beats = Array.isArray(script.timeline) ? script.timeline : [];
  if (beats.length === 0) {
    if (typeof script.targetDurationSeconds === 'number' && script.targetDurationSeconds > 0) {
      return Math.round(script.targetDurationSeconds);
    }
    return 0;
  }
  const format = script.productionFormat || 'talking_head';
  const isNonSpoken =
    format === 'cinematic_visual' || format === 'text_over_broll' || format === 'custom_plan';
  return beats.reduce(
    (sum, beat) =>
      sum +
      computeBeatDurationSeconds(beat, wpm, {
        isNonSpokenVisualFormat: isNonSpoken,
        productionFormat: format,
      }),
    0
  );
}

export const VIDEO_LENGTH_PRESETS = [30, 40, 50, 60, 90] as const;

export const VIDEO_UPLOAD_CHUNK_BYTES = 4 * 1024 * 1024; // 4 MB chunks safely stay below 32 MB proxy limits
export const MAX_VIDEO_UPLOAD_BYTES = 2 * 1024 * 1024 * 1024; // 2 GB max video size (matches Gemini Files API limit)

/**
 * Calculates how many sequential chunks are required for a given video file size.
 */
export function calculateVideoChunkCount(
  fileSize: number,
  chunkSize: number = VIDEO_UPLOAD_CHUNK_BYTES
): number {
  if (fileSize <= 0 || chunkSize <= 0) return 0;
  return Math.ceil(fileSize / chunkSize);
}

export const MAX_VIDEO_UPLOAD_CHUNKS =
  calculateVideoChunkCount(MAX_VIDEO_UPLOAD_BYTES, VIDEO_UPLOAD_CHUNK_BYTES) + 2;

/**
 * Formats byte sizes concisely as KB, MB, or GB (e.g. "320 MB", "1.45 GB", "2 GB").
 */
export function formatFileSizeLabel(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  const mb = 1024 * 1024;
  const gb = 1024 * mb;
  if (bytes >= gb) {
    const val = (bytes / gb).toFixed(2).replace(/\.?0+$/, '');
    return `${val} GB`;
  }
  if (bytes >= mb) {
    const val = (bytes / mb).toFixed(1).replace(/\.0$/, '');
    return `${val} MB`;
  }
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

/**
 * Resolves a valid video MIME type from browser File.type or filename extension (.mov, .mp4, .webm, .m4v).
 */
export function inferVideoMimeType(fileName: string, reportedType?: string): string | null {
  const cleanReported = (reportedType || '').split(';')[0].trim().toLowerCase();
  if (
    cleanReported === 'video/mp4' ||
    cleanReported === 'video/quicktime' ||
    cleanReported === 'video/webm' ||
    cleanReported === 'video/mpeg' ||
    cleanReported === 'video/x-m4v'
  ) {
    return cleanReported;
  }

  const lower = (fileName || '').toLowerCase();
  if (lower.endsWith('.mov')) return 'video/quicktime';
  if (lower.endsWith('.mp4')) return 'video/mp4';
  if (lower.endsWith('.webm')) return 'video/webm';
  if (lower.endsWith('.m4v')) return 'video/x-m4v';
  if (lower.endsWith('.mpeg') || lower.endsWith('.mpg')) return 'video/mpeg';
  return cleanReported.startsWith('video/') ? 'video/mp4' : null;
}

/**
 * Safely parses JSON from fetch responses, turning HTML gateway/proxy error pages (413/502/504) into readable errors.
 */
export async function parseJsonResponse<T extends Record<string, unknown>>(res: Response): Promise<T> {
  const rawText = await res.text();
  const trimmed = rawText.trim();
  if (!trimmed) {
    if (!res.ok) {
      throw new Error(`Server returned an empty error response (HTTP ${res.status}).`);
    }
    return {} as T;
  }

  try {
    return JSON.parse(trimmed) as T;
  } catch {
    if (res.status === 413) {
      throw new Error('Upload chunk exceeded the server size limit (HTTP 413). Please retry with a smaller clip.');
    }
    if (res.status === 502 || res.status === 503 || res.status === 504) {
      throw new Error(`Server is temporarily busy or restarting (HTTP ${res.status}). Please retry in a few seconds.`);
    }
    throw new Error(`Unexpected server response (HTTP ${res.status}). Please try again.`);
  }
}

/**
 * Formats seconds as M:SS (e.g. 0:04, 1:05).
 */
export function formatTimecode(totalSeconds: number): string {
  const clamped = Math.max(0, Math.round(totalSeconds));
  const mins = Math.floor(clamped / 60);
  const secs = clamped % 60;
  return `${mins}:${String(secs).padStart(2, '0')}`;
}

/**
 * Computes a realistic spoken word range for a target short-form duration (~170 WPM).
 */
export function getWordBudgetForSeconds(
  targetSeconds: number,
  wpm: number = DEFAULT_SHORTFORM_WPM
): [number, number] {
  const clamped = Math.max(10, Math.min(300, Math.round(targetSeconds || 36)));
  const ideal = Math.round((clamped * wpm) / 60);
  const minWords = Math.max(20, Math.round(ideal * 0.88));
  const maxWords = Math.max(minWords + 12, Math.round(ideal * 1.1));
  return [minWords, maxWords];
}

/**
 * Scales the 6-beat short-form blueprint timeline proportionally to any target video length (e.g. 30s, 40s, 50s, 60s, 90s).
 */
export function buildScaledBeatTimings(
  targetSeconds: number
): Array<{ timeSegment: string; section: string; purpose: string }> {
  const total = Math.max(15, Math.min(300, Math.round(targetSeconds || 36)));
  const hookEnd = Math.max(3, Math.min(5, Math.round(total * 0.11)));
  const retentionEnd = hookEnd + Math.max(2, Math.min(4, Math.round(total * 0.06)));
  const ctaDuration = Math.max(3, Math.min(6, Math.round(total * 0.09)));
  const ctaStart = Math.max(retentionEnd + 6, total - ctaDuration);
  const bodySpan = ctaStart - retentionEnd;
  const step1End = retentionEnd + Math.round(bodySpan / 3);
  const step2End = retentionEnd + Math.round((bodySpan * 2) / 3);

  return [
    {
      timeSegment: `${formatTimecode(0)} – ${formatTimecode(hookEnd)}`,
      section: 'Visual Hook',
      purpose: 'Split-screen visual contrast + bold ALL-CAPS overlay + pain-point opening line.',
    },
    {
      timeSegment: `${formatTimecode(hookEnd)} – ${formatTimecode(retentionEnd)}`,
      section: 'Retention Hook',
      purpose: 'Fast punch-in on talking head + 1 sharp sentence amplifying stakes.',
    },
    {
      timeSegment: `${formatTimecode(retentionEnd)} – ${formatTimecode(step1End)}`,
      section: 'Step 1',
      purpose: 'First concrete fix or myth-busting breakdown with shootable B-roll.',
    },
    {
      timeSegment: `${formatTimecode(step1End)} – ${formatTimecode(step2End)}`,
      section: 'Step 2',
      purpose: 'Core technical setting, workflow step, or camera/edit proof.',
    },
    {
      timeSegment: `${formatTimecode(step2End)} – ${formatTimecode(ctaStart)}`,
      section: 'Step 3',
      purpose: 'Secret-sauce finishing detail that elevates the final result.',
    },
    {
      timeSegment: `${formatTimecode(ctaStart)} – ${formatTimecode(total)}`,
      section: 'Episodic CTA',
      purpose: 'Fast cut to talking head + punchline + save/follow bridge to the next episode.',
    },
  ];
}

/**
 * Parses numeric seconds from a target length string like "~36 seconds (~95 spoken words)".
 */
export function parseTargetSeconds(targetLength: string): number {
  const match = targetLength.match(/(\d+)\s*(?:s|sec|second)/i);
  return match ? Number(match[1]) : 36;
}

/**
 * Evaluates pacing status against the target blueprint range.
 */
export function evaluatePacing(
  wordCount: number,
  minWords: number = 90,
  maxWords: number = 120
): { status: 'tight' | 'on-target' | 'long'; label: string } {
  if (wordCount === 0) {
    return {
      status: 'tight',
      label: translateFromActiveLanguage('studio:pacing.emptyDraft', undefined, 'Empty draft'),
    };
  }
  if (wordCount < minWords) {
    return {
      status: 'tight',
      label: translateFromActiveLanguage('studio:pacing.underTargetLength', undefined, 'Under target length'),
    };
  }
  if (wordCount > maxWords) {
    return {
      status: 'long',
      label: translateFromActiveLanguage('studio:pacing.overPacingBudget', undefined, 'Over pacing budget'),
    };
  }
  return {
    status: 'on-target',
    label: translateFromActiveLanguage('studio:pacing.onTargetCadence', undefined, 'On target cadence'),
  };
}

export type BeatPaceStatus = 'empty' | 'tight' | 'balanced' | 'dragging';

export interface BeatPaceAnalysis {
  beatId: string;
  index: number;
  section: string;
  timeSegment: string;
  allocatedSeconds: number;
  wordCount: number;
  estimatedSeconds: number;
  effectiveWpm: number;
  deltaSeconds: number;
  status: BeatPaceStatus;
  paceCategory: BeatPaceCategory;
  reason: string;
  suggestion: string;
  sharePercent: number;
}

export interface ScriptPaceReport {
  beats: BeatPaceAnalysis[];
  totalWords: number;
  totalAllocatedSeconds: number;
  totalEstimatedSeconds: number;
  targetSeconds: number;
  averageWpm: number;
  draggingCount: number;
  tightCount: number;
  balancedCount: number;
  hookEstimatedSeconds: number;
  hookDragging: boolean;
  overallStatus: 'balanced' | 'dragging' | 'tight' | 'empty';
  headline: string;
}

/**
 * Parses a beat time segment like "0:06 – 0:16" or "0:00-0:04" into its allocated duration in seconds.
 */
export function parseBeatTimeRangeSeconds(timeSegment: string, fallbackSeconds = 6): number {
  const matches = (timeSegment || '').match(/(\d+):(\d{2})/g);
  if (!matches || matches.length < 2) {
    const secMatches = (timeSegment || '').match(/(\d+)\s*s/gi);
    if (secMatches && secMatches.length >= 2) {
      const start = parseInt(secMatches[0], 10);
      const end = parseInt(secMatches[1], 10);
      if (Number.isFinite(start) && Number.isFinite(end) && end > start) {
        return Math.min(180, end - start);
      }
    }
    return fallbackSeconds;
  }
  const toSec = (mmss: string) => {
    const [m, s] = mmss.split(':').map(Number);
    return (Number.isFinite(m) ? m : 0) * 60 + (Number.isFinite(s) ? s : 0);
  };
  const diff = toSec(matches[1]) - toSec(matches[0]);
  return diff >= 1 && diff <= 180 ? diff : fallbackSeconds;
}

/**
 * Counts words in a single spoken line cleanly.
 */
export function countLineWords(text: string): number {
  const cleaned = (text || '').replace(/["""'']/g, '').trim();
  if (!cleaned) return 0;
  return (cleaned.match(UNICODE_SPOKEN_WORD_RE) || []).length;
}

export interface DirectorPolishBeatUpdateInput {
  beatIndex?: number;
  onScreenText?: string;
  spokenScript?: string;
  visualCue?: string;
  cameraAndFraming?: string;
  actionAndLighting?: string;
  audioOrCutCue?: string;
  voiceover?: string;
  notesOrDeliverable?: string;
}

/**
 * Strips stage directions (bracketed cues, VISUAL:/CAMERA:/DELIVERY: prefixes) so spokenScript
 * stays pure spoken dialogue for both Gravity Edit Prompt and Visual Pace Indicator.
 */
export function stripStageDirectionsFromSpoken(raw: string): string {
  const text = (raw || '').trim();
  if (!text) return '';
  return text
    .replace(/\[[^\]]{1,120}\]/g, ' ')
    .replace(
      /\((?:camera|cut|zoom|pan|pause|beat|visual|b-roll|angle|lighting|delivery|gentle|warm|soft|slow|fast|calm|smile|lean|whisper|pace|tone|energy|sfx|music)[^)]{0,100}\)/gi,
      ' '
    )
    .replace(/^(?:VISUAL|CAMERA|SHOT|B-ROLL|DELIVERY|AUDIO)\s*:\s*[^\n]+(?:\n|$)/gim, '')
    .replace(/^["“]|["”]$/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Safely merges Director Polish beat updates while keeping spokenScript strictly pure spoken dialogue
 * and visual/delivery directions in their dedicated fields.
 */
export function applyDirectorPolishTimelineUpdates(
  timeline: TimelineBeat[],
  incomingUpdates: DirectorPolishBeatUpdateInput[],
  activeFormat: ScriptBlueprint['productionFormat'] = 'talking_head'
): TimelineBeat[] {
  return timeline.map((beat, idx) => {
    const match =
      incomingUpdates.find((u) => Number(u.beatIndex) === idx) || incomingUpdates[idx];
    if (!match) return beat;

    const isNonSpoken =
      activeFormat === 'cinematic_visual' || activeFormat === 'text_over_broll';
    const isVoiceover = activeFormat === 'voiceover_broll';

    const cleanSpokenCandidate = stripStageDirectionsFromSpoken(match.spokenScript || '');
    const cleanVoiceoverCandidate = stripStageDirectionsFromSpoken(match.voiceover || '');
    const existingSpoken = (beat.spokenScript || '').trim();
    const existingVoiceover = (beat.voiceover || '').trim();

    let nextSpoken = existingSpoken;
    let nextVoiceover = beat.voiceover;

    if (isNonSpoken) {
      nextSpoken = cleanSpokenCandidate || (match.spokenScript !== undefined ? '' : existingSpoken);
    } else if (isVoiceover) {
      const resolvedVo =
        cleanVoiceoverCandidate ||
        cleanSpokenCandidate ||
        existingVoiceover ||
        existingSpoken;
      nextVoiceover = resolvedVo;
      nextSpoken = resolvedVo;
    } else {
      nextSpoken = cleanSpokenCandidate || cleanVoiceoverCandidate || existingSpoken;
    }

    return {
      ...beat,
      visualCue: match.visualCue?.trim() || beat.visualCue,
      onScreenText: match.onScreenText?.trim() || beat.onScreenText,
      spokenScript: nextSpoken,
      ...(nextVoiceover !== undefined ? { voiceover: nextVoiceover } : {}),
      ...(match.cameraAndFraming?.trim()
        ? { cameraAndFraming: match.cameraAndFraming.trim() }
        : {}),
      ...(match.actionAndLighting?.trim()
        ? { actionAndLighting: match.actionAndLighting.trim() }
        : {}),
      ...(match.audioOrCutCue?.trim()
        ? { audioOrCutCue: match.audioOrCutCue.trim() }
        : {}),
      ...(match.notesOrDeliverable?.trim()
        ? { notesOrDeliverable: match.notesOrDeliverable.trim() }
        : {}),
    };
  });
}

/**
 * Analyzes beat-by-beat timing and pacing across a script so the editor can show a Visual Pace Indicator
 * highlighting exactly which sections drag (over-worded, long un-cut monologues, slow hook, or under-filled dead air).
 */
export function analyzeScriptPacing(
  script: Pick<ScriptBlueprint, 'timeline' | 'targetLength' | 'targetDurationSeconds' | 'productionFormat'>,
  wpm: number = DEFAULT_SHORTFORM_WPM
): ScriptPaceReport {
  const timeline = script.timeline || [];
  const targetSeconds =
    typeof script.targetDurationSeconds === 'number' &&
    Number.isFinite(script.targetDurationSeconds) &&
    script.targetDurationSeconds >= 20
      ? Math.round(script.targetDurationSeconds)
      : parseTargetSeconds(script.targetLength || '~50 seconds');
  const format = script.productionFormat || 'talking_head';
  const isNonSpokenVisualFormat =
    format === 'cinematic_visual' || format === 'text_over_broll' || format === 'custom_plan';

  if (timeline.length === 0) {
    return {
      beats: [],
      totalWords: 0,
      totalAllocatedSeconds: 0,
      totalEstimatedSeconds: 0,
      targetSeconds,
      averageWpm: 0,
      draggingCount: 0,
      tightCount: 0,
      balancedCount: 0,
      hookEstimatedSeconds: 0,
      hookDragging: false,
      overallStatus: 'empty',
      headline: 'Add timeline beats to inspect pacing.',
    };
  }

  const hasAnyResizedBeat = timeline.some(
    (b) =>
      typeof b.targetDurationSeconds === 'number' &&
      Number.isFinite(b.targetDurationSeconds) &&
      b.targetDurationSeconds >= 1
  );

  const rawRows = timeline.map((beat, index) => {
    const hasExplicitTarget =
      typeof beat.targetDurationSeconds === 'number' &&
      Number.isFinite(beat.targetDurationSeconds) &&
      beat.targetDurationSeconds >= 1;
    const allocatedSeconds = hasExplicitTarget
      ? Math.max(1, Math.min(180, Math.round(beat.targetDurationSeconds!)))
      : parseBeatTimeRangeSeconds(beat.timeSegment, 6);
    const spokenSource =
      format === 'voiceover_broll'
        ? beat.voiceover || beat.spokenScript || ''
        : beat.spokenScript || '';
    const wordCount = countLineWords(spokenSource);
    const spokenEstimatedSeconds =
      wordCount > 0 ? Math.max(1, Math.round((wordCount / wpm) * 60)) : 0;
    const estimatedSeconds = computeBeatDurationSeconds(beat, wpm, {
      isNonSpokenVisualFormat,
      productionFormat: format,
    });
    const paceDurationDenominator = allocatedSeconds > 0 ? allocatedSeconds : estimatedSeconds;
    const effectiveWpm =
      paceDurationDenominator > 0 ? Math.round((wordCount / paceDurationDenominator) * 60) : 0;
    const deltaSeconds = (isNonSpokenVisualFormat ? allocatedSeconds : spokenEstimatedSeconds) - allocatedSeconds;
    const isOpeningHook = index === 0 || /hook/i.test(beat.section);
    const isShortSlot = allocatedSeconds <= 4;
    const maxRecommendedWords = Math.max(4, Math.round((allocatedSeconds * (wpm * 1.12)) / 60));

    let status: BeatPaceStatus = 'balanced';
    let reason = 'On-beat cadence';
    let suggestion = 'Hold this rhythm';

    if (isNonSpokenVisualFormat) {
      const hasContent = Boolean(
        (beat.cameraAndFraming || '').trim() ||
          (beat.actionAndLighting || '').trim() ||
          (beat.visualCue || '').trim() ||
          (beat.onScreenText || '').trim() ||
          (beat.notesOrDeliverable || '').trim() ||
          (beat.audioOrCutCue || '').trim()
      );
      if (!hasContent) {
        status = 'empty';
        reason = 'Add visual / shot direction';
        suggestion = `Describe the ${allocatedSeconds}s visual action or framing`;
      } else if (allocatedSeconds > 7 && format === 'cinematic_visual') {
        status = 'tight';
        reason = `${allocatedSeconds}s single shot hold`;
        suggestion = 'Keep movement or lighting evolution active through the hold';
      } else {
        status = 'balanced';
        reason = `${allocatedSeconds}s visual beat`;
        suggestion = 'Tight visual rhythm';
      }
    } else if (wordCount === 0) {
      status = 'empty';
      reason = format === 'voiceover_broll' ? 'No voiceover line yet' : 'No spoken script yet';
      suggestion = `Add ~${Math.round((allocatedSeconds * wpm) / 60)} words or mark as visual-only`;
    } else if (isOpeningHook && (spokenEstimatedSeconds > Math.max(allocatedSeconds + 1, 5) || wordCount > 18)) {
      const excessWords = Math.max(2, wordCount - Math.min(maxRecommendedWords, 14));
      status = 'dragging';
      reason = `Hook runs ~${spokenEstimatedSeconds}s (target <= 4-5s)`;
      suggestion = `Trim ~${excessWords} words so the hook lands before viewers swipe`;
    } else if (deltaSeconds >= (isShortSlot ? 2 : 3) || effectiveWpm > HARD_MAX_SHORTFORM_WPM) {
      const excessWords = Math.max(2, wordCount - maxRecommendedWords);
      status = 'dragging';
      reason = `+${Math.max(1, deltaSeconds)}s over slot (${effectiveWpm} WPM)`;
      suggestion = `Cut ~${excessWords} words (-${Math.max(1, deltaSeconds)}s) or split into 2 visual cuts`;
    } else if (spokenEstimatedSeconds >= 13) {
      const excessWords = Math.max(3, wordCount - Math.round((10 * wpm) / 60));
      status = 'dragging';
      reason = `Long ${spokenEstimatedSeconds}s monologue block`;
      suggestion = `Split B-roll halfway or trim ~${excessWords} words to keep retention high`;
    } else if (allocatedSeconds >= 11 && deltaSeconds <= -4 && effectiveWpm < 110) {
      status = 'dragging';
      reason = `${allocatedSeconds}s slot with ${Math.abs(deltaSeconds)}s dead air`;
      suggestion = `Tighten time segment by ~${Math.abs(deltaSeconds)}s or add a punchy B-roll beat`;
    } else if (deltaSeconds <= -2 && allocatedSeconds >= 5 && effectiveWpm < 125) {
      status = 'tight';
      reason = `Fast ${spokenEstimatedSeconds}s read inside ${allocatedSeconds}s slot`;
      suggestion = 'Crisp room for a visual pause or B-roll reveal';
    } else {
      status = 'balanced';
      reason = `${spokenEstimatedSeconds}s read fits ${allocatedSeconds}s slot`;
      suggestion = 'Dialed-in short-form pace';
    }

    const paceCategory: BeatPaceCategory = isNonSpokenVisualFormat
      ? status === 'empty'
        ? 'empty'
        : 'on_pace'
      : computeBeatPaceCategory(wordCount, paceDurationDenominator);

    return {
      beatId: beat.id,
      index,
      section: beat.section || `Beat ${index + 1}`,
      timeSegment: beat.timeSegment || '',
      allocatedSeconds,
      wordCount,
      estimatedSeconds,
      effectiveWpm,
      deltaSeconds,
      status,
      paceCategory,
      reason,
      suggestion,
    };
  });

  const totalWeight = rawRows.reduce(
    (sum, r) => sum + Math.max(r.estimatedSeconds, r.allocatedSeconds, 2),
    0
  );

  const beats: BeatPaceAnalysis[] = rawRows.map((row) => ({
    ...row,
    sharePercent:
      totalWeight > 0
        ? Math.max(6, Math.round((Math.max(row.estimatedSeconds, row.allocatedSeconds, 2) / totalWeight) * 100))
        : Math.round(100 / rawRows.length),
  }));

  const totalWords = beats.reduce((s, b) => s + b.wordCount, 0);
  const totalAllocatedSeconds = beats.reduce((s, b) => s + b.allocatedSeconds, 0);
  // Deterministic invariant: total estimated duration ALWAYS equals the exact sum of beat durations
  const totalEstimatedSeconds = beats.reduce((s, b) => s + b.estimatedSeconds, 0);
  const averageWpm =
    totalAllocatedSeconds > 0 ? Math.round((totalWords / totalAllocatedSeconds) * 60) : 0;

  const draggingCount = beats.filter((b) => b.status === 'dragging').length;
  const tightCount = beats.filter((b) => b.status === 'tight').length;
  const balancedCount = beats.filter((b) => b.status === 'balanced').length;
  const hookBeat = beats[0];
  const hookEstimatedSeconds = hookBeat?.estimatedSeconds ?? 0;
  const hookDragging = hookBeat?.status === 'dragging';

  let overallStatus: ScriptPaceReport['overallStatus'] = 'balanced';
  let headline = `Smooth ~${totalEstimatedSeconds}s flow across ${beats.length} beats`;

  if (isNonSpokenVisualFormat) {
    const filledCount = beats.filter((b) => b.status !== 'empty').length;
    if (filledCount === 0) {
      overallStatus = 'empty';
      headline = 'Fill visual framing & cut cues to lock timeline pacing.';
    } else {
      overallStatus = 'balanced';
      headline = `${beats.length} visual beats · ~${totalAllocatedSeconds}s total runtime`;
    }
  } else if (totalWords === 0) {
    overallStatus = 'empty';
    headline = 'Draft spoken lines to unlock beat-by-beat pacing diagnostics.';
  } else if (draggingCount > 0) {
    overallStatus = 'dragging';
    const draggingNames = beats
      .filter((b) => b.status === 'dragging')
      .map((b) => b.section)
      .slice(0, 2)
      .join(' & ');
    headline = `${draggingCount} ${draggingCount === 1 ? 'section' : 'sections'} may drag (${draggingNames})`;
  } else if (totalEstimatedSeconds < Math.max(12, targetSeconds - 8)) {
    overallStatus = 'tight';
    headline = `Fast cut (~${totalEstimatedSeconds}s vs ~${targetSeconds}s target) — lean & punchy`;
  }

  return {
    beats,
    totalWords,
    totalAllocatedSeconds,
    totalEstimatedSeconds,
    targetSeconds,
    averageWpm,
    draggingCount,
    tightCount,
    balancedCount,
    hookEstimatedSeconds,
    hookDragging,
    overallStatus,
    headline,
  };
}

/**
 * Programmatically computes and calibrates each beat's start–end timeSegment from its actual
 * spoken word count (targeting 140–160 WPM / ~2.5 words/sec, hard maximum 180 WPM / 3.0 words/sec)
 * plus silent B-roll buffer seconds so generated scripts never pack impossible word counts into
 * short windows (like 15 words in a 2-second beat) and align with analyzeScriptPacing.
 */
export function calibrateScriptTimelineTimestamps<
  T extends {
    id?: string;
    timeSegment: string;
    section: string;
    visualCue?: string;
    onScreenText?: string;
    spokenScript: string;
  }
>(
  timeline: T[],
  wpm: number = DEFAULT_SHORTFORM_WPM
): {
  timeline: T[];
  totalAllocatedSeconds: number;
  targetLength: string;
} {
  if (!Array.isArray(timeline) || timeline.length === 0) {
    return {
      timeline: [],
      totalAllocatedSeconds: 0,
      targetLength: '~36 seconds',
    };
  }

  const hasCustomWpm = typeof wpm === 'number' && Number.isFinite(wpm) && wpm !== DEFAULT_SHORTFORM_WPM;
  const safeWpm = hasCustomWpm
    ? Math.max(110, Math.min(190, Math.round(wpm)))
    : Math.max(130, Math.min(HARD_MAX_SHORTFORM_WPM, DEFAULT_SHORTFORM_WPM));
  const maxWordsPerSecCap = hasCustomWpm ? Math.max(1.85, safeWpm / 60) : 2.65;
  let cursor = 0;

  const calibrated = timeline.map((beat, idx) => {
    const wordCount = countLineWords(beat.spokenScript || '');
    const isOpeningHook = idx === 0 || /hook/i.test(beat.section || '');

    let allocatedSeconds: number;
    if (wordCount === 0) {
      allocatedSeconds = 3;
    } else {
      const estimatedAtTarget = Math.max(1, Math.round((wordCount / safeWpm) * 60));
      const minSecondsForWpmCap = Math.ceil(wordCount / maxWordsPerSecCap);
      allocatedSeconds = Math.max(2, estimatedAtTarget, minSecondsForWpmCap);

      // Keep opening hook within a crisp 2-5s window unless the spoken words physically require more time
      if (isOpeningHook && wordCount <= 13 && !hasCustomWpm) {
        allocatedSeconds = Math.min(5, Math.max(2, allocatedSeconds));
      }
    }

    const startSec = cursor;
    const endSec = cursor + allocatedSeconds;
    cursor = endSec;

    return {
      ...beat,
      section:
        !isOpeningHook && /^episodic cta$/i.test((beat.section || '').trim())
          ? beat.section
          : beat.section,
      timeSegment: `${formatTimecode(startSec)} – ${formatTimecode(endSec)}`,
    };
  });

  return {
    timeline: calibrated,
    totalAllocatedSeconds: cursor,
    targetLength: `~${Math.max(15, cursor)} seconds`,
  };
}

export interface VerifiableBriefFact {
  fullPhrase: string;
  numberValue: string;
  unit: string;
  preposition: string;
  targetObject: string;
}

/**
 * Extracts concrete measurement + target phrases from a user's brief or interview answers
 * (e.g., "60 cm from the face", "45 degrees from the key light", "1.5 m from the subject").
 */
export function extractVerifiableBriefFacts(briefText: string): VerifiableBriefFact[] {
  const cleaned = (briefText || '').trim();
  if (!cleaned) return [];

  const facts: VerifiableBriefFact[] = [];
  const regex =
    /\b(\d+(?:\.\d+)?)\s*(cm|mm|m|meters?|in|inch|inches|ft|feet|°|deg|degrees)\s+(from|to|off|above|below|behind|in front of)\s+((?:the|your|my|a|an|his|her|their)\s+[a-z0-9_-]+|[a-z0-9_-]+)/gi;

  let match: RegExpExecArray | null;
  while ((match = regex.exec(cleaned)) !== null) {
    const fullPhrase = match[0].replace(/\s+/g, ' ').trim();
    facts.push({
      fullPhrase,
      numberValue: match[1],
      unit: match[2],
      preposition: match[3],
      targetObject: match[4].replace(/\s+/g, ' ').trim(),
    });
  }
  return facts;
}

/**
 * Builds strict prompt instructions enforcing verbatim preservation of user-supplied facts/measurements
 * and prohibiting fabricated first-person biographical stories or fake struggles.
 */
export function buildFactualPreservationPromptRules(userBriefText: string): string {
  const facts = extractVerifiableBriefFacts(userBriefText);
  const verbatimList =
    facts.length > 0
      ? `\n- VERBATIM MEASUREMENT LOCK: The user explicitly specified: ${facts
          .map((f) => `"${f.fullPhrase}"`)
          .join(', ')}. You MUST keep ${facts
          .map((f) => `"${f.fullPhrase}"`)
          .join(', ')} word-for-word in every slide, beat, visual cue, and caption where that measurement appears (NEVER mutate the target noun, e.g. never change "${facts[0].fullPhrase}" into "${facts[0].numberValue} ${facts[0].unit} ${facts[0].preposition} the wall" or any other object).`
      : '';

  return `STRICT FACTUAL PRESERVATION & ANTI-FABRICATION RULES (MANDATORY):
- FACTUAL PRESERVATION RULE: Preserve every user-supplied measurement, distance, angle, camera/lighting setting, and concrete instruction verbatim across all hooks, beats, slides, visual directions, and captions (e.g., if the brief specifies "60 cm from the face", it MUST remain "60 cm from the face" everywhere—never silently changed to "60 cm from the wall").${verbatimList}
- ANTI-FABRICATION RULE (ZERO FAKE AUTOBIOGRAPHY): NEVER invent first-person biographical stories, fake personal struggles, or unstated personal experiences (such as "I almost quit filming at night", "My 2AM desk lamp", "wasted money on bulky gear during a solo trip", or fake client anecdotes) unless the user explicitly wrote those exact experiences in their input.`;
}

const FABRICATED_AUTOBIOGRAPHY_PATTERNS: Array<{
  pattern: RegExp;
  requiredKeywordInBrief: RegExp;
}> = [
  {
    pattern: /\bI almost quit filming(?:\s+at night)?(?:\s+until\s+I\s+|[^,.!?]*[,.!?]\s*)/gi,
    requiredKeywordInBrief: /\balmost quit\b/i,
  },
  {
    pattern: /\bmy 2\s*AM desk lamp[^,.!?]*?(?:\s+until\s+I\s+|[,.!?]\s*)/gi,
    requiredKeywordInBrief: /\b2\s*AM\b|\bdesk lamp\b/i,
  },
  {
    pattern: /\b(?:I\s+)?wasted (?:so much )?money on bulky gear(?: during a solo trip)?(?:\s+until\s+I\s+|[^,.!?]*[,.!?]\s*)/gi,
    requiredKeywordInBrief: /\bwasted\b|\bbulky gear\b|\bsolo trip\b/i,
  },
  {
    pattern: /\bduring a solo trip I (?:learned|realized|ruined|wasted)(?:[^,.!?]*[,.!?]\s*)/gi,
    requiredKeywordInBrief: /\bsolo trip\b/i,
  },
];

function sanitizeGeneratedStringWithBriefFacts(
  text: string,
  briefText: string,
  facts: VerifiableBriefFact[]
): string {
  if (typeof text !== 'string' || !text.trim()) return text;
  let result = text;

  // 1. Restore any mutated measurement target back to the user's exact phrase
  for (const fact of facts) {
    const escapedNum = fact.numberValue.replace('.', '\\.');
    const escapedUnit = fact.unit.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const escapedPrep = fact.preposition.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const mutatedRegex = new RegExp(
      `\\b${escapedNum}\\s*${escapedUnit}\\s+${escapedPrep}\\s+(?:(?:the|your|my|a|an|his|her|their)\\s+[a-z0-9_-]+|[a-z0-9_-]+)`,
      'gi'
    );
    result = result.replace(mutatedRegex, fact.fullPhrase);
  }

  // 2. Strip fabricated first-person biographical struggles that were never in the user's brief
  for (const rule of FABRICATED_AUTOBIOGRAPHY_PATTERNS) {
    if (!rule.requiredKeywordInBrief.test(briefText)) {
      result = result.replace(rule.pattern, '').trim();
    }
  }

  return result.replace(/\s{2,}/g, ' ');
}

/**
 * Deterministically enforces user-supplied measurement phrases and strips unrequested
 * fabricated first-person biographical stories across generated scripts, ideas, or carousels.
 */
export function enforceBriefFactsAndAntiFabrication<T>(payload: T, userBriefText: string): T {
  if (!payload || typeof payload !== 'object') return payload;
  const brief = String(userBriefText || '');
  const facts = extractVerifiableBriefFacts(brief);

  const transformValue = (val: unknown): unknown => {
    if (typeof val === 'string') {
      return sanitizeGeneratedStringWithBriefFacts(val, brief, facts);
    }
    if (Array.isArray(val)) {
      return val.map(transformValue);
    }
    if (val && typeof val === 'object') {
      const next: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(val as Record<string, unknown>)) {
        next[k] = transformValue(v);
      }
      return next;
    }
    return val;
  };

  return transformValue(payload) as T;
}

/**
 * Extracts a Google Docs document ID from a full Google Docs URL or raw ID string.
 */
export function extractGoogleDocId(input: string): string | null {
  const trimmed = input.trim();
  if (!trimmed) return null;

  const urlMatch = trimmed.match(/\/document\/d\/([a-zA-Z0-9_-]{10,})/);
  if (urlMatch?.[1]) {
    return urlMatch[1];
  }

  // Raw Google Docs IDs are typically 20+ URL-safe base64-like characters
  if (/^[a-zA-Z0-9_-]{15,}$/.test(trimmed)) {
    return trimmed;
  }

  return null;
}

/**
 * Checks whether a space-delimited OAuth scope string contains the required scope.
 */
export function hasRequiredScope(grantedScopes: string | undefined | null, requiredScope: string): boolean {
  if (!grantedScopes || !requiredScope) return false;
  const scopes = grantedScopes
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  return scopes.includes(requiredScope);
}

/**
 * Detects Google API 403 insufficient authentication scope error messages.
 */
export function isInsufficientScopeError(message: string | undefined | null): boolean {
  if (!message) return false;
  const lower = message.toLowerCase();
  return (
    lower.includes('insufficient authentication scopes') ||
    lower.includes('access_token_scope_insufficient') ||
    lower.includes('insufficientpermissions') ||
    lower.includes('insufficient permission') ||
    lower.includes('google docs permission was not granted')
  );
}

/**
 * Extracts plain text from a Google Docs API v1 document JSON response (paragraphs and tables).
 */
export function extractTextFromGoogleDoc(docJson: unknown): string {
  if (!docJson || typeof docJson !== 'object') return '';
  const body = (docJson as { body?: { content?: unknown[] } }).body;
  if (!body?.content || !Array.isArray(body.content)) return '';

  const chunks: string[] = [];

  const readElements = (elements: unknown[]) => {
    for (const element of elements) {
      if (!element || typeof element !== 'object') continue;
      const item = element as Record<string, unknown>;

      if (item.paragraph && typeof item.paragraph === 'object') {
        const para = item.paragraph as { elements?: Array<{ textRun?: { content?: string } }> };
        if (Array.isArray(para.elements)) {
          const line = para.elements
            .map((el) => el.textRun?.content ?? '')
            .join('');
          if (line) chunks.push(line);
        }
      } else if (item.table && typeof item.table === 'object') {
        const table = item.table as {
          tableRows?: Array<{
            tableCells?: Array<{ content?: unknown[] }>;
          }>;
        };
        if (Array.isArray(table.tableRows)) {
          for (const row of table.tableRows) {
            const cellTexts: string[] = [];
            for (const cell of row.tableCells ?? []) {
              const inner: string[] = [];
              if (Array.isArray(cell.content)) {
                for (const cellEl of cell.content) {
                  const p = (cellEl as { paragraph?: { elements?: Array<{ textRun?: { content?: string } }> } }).paragraph;
                  if (p?.elements) {
                    inner.push(p.elements.map((e) => e.textRun?.content ?? '').join('').trim());
                  }
                }
              }
              cellTexts.push(inner.filter(Boolean).join(' '));
            }
            chunks.push(cellTexts.join(' | ') + '\n');
          }
        }
      }
    }
  };

  readElements(body.content);
  return chunks.join('').replace(/\n{3,}/g, '\n\n').trim();
}

/**
 * Formats a ScriptBlueprint into clean Markdown matching the Production Blueprint format.
 */
export function scriptToMarkdown(script: ScriptBlueprint): string {
  const words = countSpokenWords(script.timeline);
  const estSec = estimateDurationSeconds(words);
  const fullTitle = script.subtitle
    ? `Day ${script.dayNumber}: ${script.title} (${script.subtitle})`
    : `Day ${script.dayNumber}: ${script.title}`;

  const rows = script.timeline
    .map(
      (b) =>
        `| ${b.timeSegment} | ${b.section} | ${b.visualCue.replace(/\|/g, '/')} | ${b.onScreenText.replace(/\|/g, '/')} | "${b.spokenScript.replace(/\|/g, '/')}" |`
    )
    .join('\n');

  return [
    `# ${fullTitle}`,
    '',
    `- **Target Length:** ${script.targetLength || `~${estSec} seconds`} (~${words} spoken words)`,
    `- **Goal:** ${script.goal}`,
    '',
    '## 1. Studio & Visual Setup',
    `- **Framing & Lighting:** ${script.studioSetup.framingAndLighting}`,
    `- **B-Roll Needed:** ${script.studioSetup.bRollNeeded}`,
    '',
    '## 2. Second-by-Second Script & Visual Timeline',
    '',
    '| Time Segment | Section | Visual Cue / B-Roll | On-Screen Text | Spoken Script |',
    '| --- | --- | --- | --- | --- |',
    rows,
    '',
    `## Caption for Day ${script.dayNumber}`,
    '',
    script.caption,
  ].join('\n');
}

/**
 * Formats a ScriptBlueprint into clean structured text for Google Docs insertion.
 */
export function scriptToGoogleDocText(script: ScriptBlueprint, isAppending = false): string {
  const words = countSpokenWords(script.timeline);
  const fullTitle = script.subtitle
    ? `Day ${script.dayNumber}: ${script.title} (${script.subtitle})`
    : `Day ${script.dayNumber}: ${script.title}`;

  const timelineLines = script.timeline.map((beat) =>
    [
      `[${beat.timeSegment}] ${beat.section.toUpperCase()}`,
      `  Visual Cue / B-Roll: ${beat.visualCue}`,
      `  On-Screen Text: ${beat.onScreenText || '—'}`,
      `  Spoken Script: "${beat.spokenScript}"`,
    ].join('\n')
  );

  const prefix = isAppending ? '\n\n________________________________________\n\n' : '';

  return (
    prefix +
    [
      fullTitle,
      `• Target Length: ${script.targetLength} (~${words} spoken words)`,
      `• Goal: ${script.goal}`,
      '',
      '1. Studio & Visual Setup',
      `• Framing & Lighting: ${script.studioSetup.framingAndLighting}`,
      `• B-Roll Needed: ${script.studioSetup.bRollNeeded}`,
      '',
      '2. Second-by-Second Script & Visual Timeline',
      ...timelineLines,
      '',
      `Caption for Day ${script.dayNumber}`,
      script.caption,
      '',
    ].join('\n')
  );
}

export interface GoogleDocTableCell {
  content?: Array<{
    startIndex?: number;
    endIndex?: number;
    paragraph?: {
      elements?: Array<{
        startIndex?: number;
        endIndex?: number;
        textRun?: { content?: string };
      }>;
    };
  }>;
}

export interface GoogleDocStructuralElement {
  startIndex?: number;
  endIndex?: number;
  paragraph?: {
    elements?: Array<{
      startIndex?: number;
      endIndex?: number;
      textRun?: { content?: string };
    }>;
  };
  table?: {
    tableRows?: Array<{
      tableCells?: GoogleDocTableCell[];
    }>;
  };
}

export interface GoogleDocStructure {
  documentId?: string;
  title?: string;
  body?: {
    content?: GoogleDocStructuralElement[];
  };
}

const DOC_RGB = {
  obsidian: { red: 0.043, green: 0.071, blue: 0.082 }, // #0B1215
  headerBg: { red: 0.059, green: 0.114, blue: 0.141 }, // #0F1D24
  cinemaTeal: { red: 0.059, green: 0.239, blue: 0.29 }, // #0F3D4A
  amberAccent: { red: 0.722, green: 0.353, blue: 0.051 }, // #38bdf8
  bodyInk: { red: 0.11, green: 0.157, blue: 0.176 }, // #1C282D
  mutedSlate: { red: 0.286, green: 0.365, blue: 0.4 }, // #495D66
  white: { red: 1, green: 1, blue: 1 },
  metaLabelBg: { red: 0.925, green: 0.953, blue: 0.961 }, // #ECF3F5
  zebraBg: { red: 0.957, green: 0.973, blue: 0.976 }, // #F4F8F9
  borderMuted: { red: 0.82, green: 0.875, blue: 0.894 }, // #D1DFE4
  headingRule: { red: 0.76, green: 0.835, blue: 0.863 }, // #C2D5DC
};

function makeCellBorder(rgb = DOC_RGB.borderMuted, widthPt = 0.75) {
  return {
    color: { color: { rgbColor: rgb } },
    width: { magnitude: widthPt, unit: 'PT' },
    dashStyle: 'SOLID',
  };
}

function getEffectiveBeats(script: ScriptBlueprint): TimelineBeat[] {
  if (script.timeline.length > 0) {
    return script.timeline;
  }
  return [
    {
      id: 'placeholder-beat',
      timeSegment: '0:00 – 0:04',
      section: 'Visual Hook',
      visualCue: '—',
      onScreenText: '—',
      spokenScript: '',
    },
  ];
}

function getDocHeadings(script: ScriptBlueprint) {
  const kicker = 'REVENCO.FILM  ·  PRODUCTION BLUEPRINT';
  const titleLine = `Day ${script.dayNumber}: ${script.title || 'Untitled Script'}`;
  const subtitleLine = script.subtitle?.trim() || '';
  const studioHeading = '1. Studio & Visual Setup';
  const timelineHeading = '2. Second-by-Second Script & Visual Timeline';
  const captionHeading = `3. Social Caption (Day ${script.dayNumber})`;
  return {
    kicker,
    titleLine,
    subtitleLine,
    studioHeading,
    timelineHeading,
    captionHeading,
  };
}

/**
 * Pass 1: Inserts document page margins (for new docs), section headings,
 * and 4 structured Google Docs tables in reverse order at `insertIndex` so
 * we never have to guess internal table UTF-16 lengths.
 */
export function buildGoogleDocSkeletonRequests(
  script: ScriptBlueprint,
  insertIndex: number,
  isAppending = false
): Array<Record<string, unknown>> {
  const beats = getEffectiveBeats(script);
  const {
    kicker,
    titleLine,
    subtitleLine,
    studioHeading,
    timelineHeading,
    captionHeading,
  } = getDocHeadings(script);

  const requests: Array<Record<string, unknown>> = [];

  if (!isAppending) {
    requests.push({
      updateDocumentStyle: {
        documentStyle: {
          marginTop: { magnitude: 46.8, unit: 'PT' },
          marginBottom: { magnitude: 46.8, unit: 'PT' },
          marginLeft: { magnitude: 46.8, unit: 'PT' },
          marginRight: { magnitude: 46.8, unit: 'PT' },
        },
        fields: 'marginTop,marginBottom,marginLeft,marginRight',
      },
    });
  }

  const headerLines = subtitleLine
    ? `${kicker}\n${titleLine}\n${subtitleLine}\n`
    : `${kicker}\n${titleLine}\n`;

  // Insert in strict reverse order at the exact same `insertIndex`
  // Resulting document order:
  //   Header block -> Meta Table (3x2) -> Heading 1 -> Studio Table (2x2)
  //   -> Heading 2 -> Timeline Table ((N+1)x5) -> Heading 3 -> Caption Box (1x1)
  requests.push(
    {
      insertTable: {
        rows: 1,
        columns: 1,
        location: { index: insertIndex },
      },
    },
    {
      insertText: {
        location: { index: insertIndex },
        text: `${captionHeading}\n`,
      },
    },
    {
      insertTable: {
        rows: beats.length + 1,
        columns: 5,
        location: { index: insertIndex },
      },
    },
    {
      insertText: {
        location: { index: insertIndex },
        text: `${timelineHeading}\n`,
      },
    },
    {
      insertTable: {
        rows: 2,
        columns: 2,
        location: { index: insertIndex },
      },
    },
    {
      insertText: {
        location: { index: insertIndex },
        text: `${studioHeading}\n`,
      },
    },
    {
      insertTable: {
        rows: 3,
        columns: 2,
        location: { index: insertIndex },
      },
    },
    {
      insertText: {
        location: { index: insertIndex },
        text: headerLines,
      },
    }
  );

  if (isAppending) {
    requests.push({
      insertPageBreak: {
        location: { index: insertIndex },
      },
    });
  }

  return requests;
}

interface CellFillTask {
  index: number;
  text: string;
  fontFamily: string;
  fontSizePt: number;
  bold?: boolean;
  italic?: boolean;
  color: { red: number; green: number; blue: number };
  lineSpacing?: number;
  spaceAbovePt?: number;
  spaceBelowPt?: number;
}

function getCellStartIndex(
  tableEl: GoogleDocStructuralElement | undefined,
  rowIndex: number,
  colIndex: number
): number | null {
  const cell = tableEl?.table?.tableRows?.[rowIndex]?.tableCells?.[colIndex];
  const firstPara = cell?.content?.[0];
  const idx = firstPara?.paragraph?.elements?.[0]?.startIndex ?? firstPara?.startIndex;
  return typeof idx === 'number' ? idx : null;
}

/**
 * Pass 2: Reads the exact live structural indices from Google Docs after Pass 1,
 * applies clean table geometry/shading/borders/headings, and populates all cells
 * in strict descending `startIndex` order so no index ever drifts.
 */
export function buildGoogleDocPopulationRequests(
  script: ScriptBlueprint,
  docJson: GoogleDocStructure,
  insertStartIndex: number,
  existingTableCount = 0
): Array<Record<string, unknown>> {
  const content = docJson.body?.content ?? [];
  const allTables = content.filter((el) => Boolean(el.table));
  const newTables = allTables.slice(existingTableCount);
  if (newTables.length < 4) {
    throw new Error('Google Docs table layout did not initialize cleanly. Please try exporting again.');
  }

  const [metaTable, setupTable, timelineTable, captionTable] = newTables.slice(-4);
  const beats = getEffectiveBeats(script);
  const words = countSpokenWords(script.timeline);
  const estSec = estimateDurationSeconds(words);
  const {
    kicker,
    titleLine,
    subtitleLine,
    studioHeading,
    timelineHeading,
    captionHeading,
  } = getDocHeadings(script);

  const requests: Array<Record<string, unknown>> = [];

  // 1. Style Header & Section Heading Paragraphs (non-index-shifting)
  const newParagraphs = content.filter(
    (el) => Boolean(el.paragraph) && (el.startIndex ?? 0) >= insertStartIndex
  );

  for (const el of newParagraphs) {
    const rawText = (el.paragraph?.elements ?? [])
      .map((pe) => pe.textRun?.content ?? '')
      .join('')
      .trim();
    const start = el.startIndex ?? 0;
    const end = el.endIndex ?? start;
    const textEnd = Math.max(start, end - 1);

    if (!rawText || textEnd <= start) continue;

    if (rawText === kicker) {
      requests.push(
        {
          updateParagraphStyle: {
            range: { startIndex: start, endIndex: end },
            paragraphStyle: {
              namedStyleType: 'NORMAL_TEXT',
              spaceAbove: { magnitude: 0, unit: 'PT' },
              spaceBelow: { magnitude: 3, unit: 'PT' },
              keepWithNext: true,
            },
            fields: 'namedStyleType,spaceAbove,spaceBelow,keepWithNext',
          },
        },
        {
          updateTextStyle: {
            range: { startIndex: start, endIndex: textEnd },
            textStyle: {
              weightedFontFamily: { fontFamily: 'JetBrains Mono', weight: 700 },
              fontSize: { magnitude: 8.5, unit: 'PT' },
              bold: true,
              foregroundColor: { color: { rgbColor: DOC_RGB.amberAccent } },
            },
            fields: 'weightedFontFamily,fontSize,bold,foregroundColor',
          },
        }
      );
    } else if (rawText === titleLine) {
      requests.push(
        {
          updateParagraphStyle: {
            range: { startIndex: start, endIndex: end },
            paragraphStyle: {
              namedStyleType: 'HEADING_1',
              spaceAbove: { magnitude: 2, unit: 'PT' },
              spaceBelow: { magnitude: subtitleLine ? 2 : 8, unit: 'PT' },
              keepWithNext: true,
            },
            fields: 'namedStyleType,spaceAbove,spaceBelow,keepWithNext',
          },
        },
        {
          updateTextStyle: {
            range: { startIndex: start, endIndex: textEnd },
            textStyle: {
              weightedFontFamily: { fontFamily: 'Plus Jakarta Sans', weight: 700 },
              fontSize: { magnitude: 19, unit: 'PT' },
              bold: true,
              foregroundColor: { color: { rgbColor: DOC_RGB.obsidian } },
            },
            fields: 'weightedFontFamily,fontSize,bold,foregroundColor',
          },
        }
      );
    } else if (subtitleLine && rawText === subtitleLine) {
      requests.push(
        {
          updateParagraphStyle: {
            range: { startIndex: start, endIndex: end },
            paragraphStyle: {
              namedStyleType: 'NORMAL_TEXT',
              spaceAbove: { magnitude: 0, unit: 'PT' },
              spaceBelow: { magnitude: 10, unit: 'PT' },
              keepWithNext: true,
            },
            fields: 'namedStyleType,spaceAbove,spaceBelow,keepWithNext',
          },
        },
        {
          updateTextStyle: {
            range: { startIndex: start, endIndex: textEnd },
            textStyle: {
              weightedFontFamily: { fontFamily: 'Plus Jakarta Sans', weight: 500 },
              fontSize: { magnitude: 11, unit: 'PT' },
              foregroundColor: { color: { rgbColor: DOC_RGB.mutedSlate } },
            },
            fields: 'weightedFontFamily,fontSize,foregroundColor',
          },
        }
      );
    } else if (
      rawText === studioHeading ||
      rawText === timelineHeading ||
      rawText === captionHeading
    ) {
      requests.push(
        {
          updateParagraphStyle: {
            range: { startIndex: start, endIndex: end },
            paragraphStyle: {
              namedStyleType: 'HEADING_2',
              spaceAbove: { magnitude: 16, unit: 'PT' },
              spaceBelow: { magnitude: 6, unit: 'PT' },
              keepWithNext: true,
              borderBottom: {
                color: { color: { rgbColor: DOC_RGB.headingRule } },
                width: { magnitude: 1, unit: 'PT' },
                padding: { magnitude: 3, unit: 'PT' },
                dashStyle: 'SOLID',
              },
            },
            fields: 'namedStyleType,spaceAbove,spaceBelow,keepWithNext,borderBottom',
          },
        },
        {
          updateTextStyle: {
            range: { startIndex: start, endIndex: textEnd },
            textStyle: {
              weightedFontFamily: { fontFamily: 'Plus Jakarta Sans', weight: 700 },
              fontSize: { magnitude: 12.5, unit: 'PT' },
              bold: true,
              foregroundColor: { color: { rgbColor: DOC_RGB.cinemaTeal } },
            },
            fields: 'weightedFontFamily,fontSize,bold,foregroundColor',
          },
        }
      );
    }
  }

  // Helper to apply column widths to a table
  const setColumnWidths = (tableStartIndex: number, widths: number[]) => {
    widths.forEach((widthPt, colIdx) => {
      requests.push({
        updateTableColumnProperties: {
          tableStartLocation: { index: tableStartIndex },
          columnIndices: [colIdx],
          tableColumnProperties: {
            widthType: 'FIXED_WIDTH',
            width: { magnitude: widthPt, unit: 'PT' },
          },
          fields: 'widthType,width',
        },
      });
    });
  };

  // Helper to style a cell range
  const styleCells = (
    tableStartIndex: number,
    rowIndex: number,
    columnIndex: number,
    rowSpan: number,
    columnSpan: number,
    bgRgb: { red: number; green: number; blue: number },
    paddingV = 6,
    paddingH = 8
  ) => {
    const border = makeCellBorder();
    requests.push({
      updateTableCellStyle: {
        tableRange: {
          tableCellLocation: {
            tableStartLocation: { index: tableStartIndex },
            rowIndex,
            columnIndex,
          },
          rowSpan,
          columnSpan,
        },
        tableCellStyle: {
          backgroundColor: { color: { rgbColor: bgRgb } },
          contentAlignment: 'TOP',
          paddingTop: { magnitude: paddingV, unit: 'PT' },
          paddingBottom: { magnitude: paddingV, unit: 'PT' },
          paddingLeft: { magnitude: paddingH, unit: 'PT' },
          paddingRight: { magnitude: paddingH, unit: 'PT' },
          borderTop: border,
          borderBottom: border,
          borderLeft: border,
          borderRight: border,
        },
        fields:
          'backgroundColor,contentAlignment,paddingTop,paddingBottom,paddingLeft,paddingRight,borderTop,borderBottom,borderLeft,borderRight',
      },
    });
  };

  // 2. Style Table 0: Episode Metadata Summary (3x2, total 518 PT)
  if (typeof metaTable.startIndex === 'number') {
    const idx = metaTable.startIndex;
    setColumnWidths(idx, [112, 406]);
    requests.push({
      updateTableRowStyle: {
        tableStartLocation: { index: idx },
        rowIndices: [0, 1, 2],
        tableRowStyle: { preventOverflow: true },
        fields: 'preventOverflow',
      },
    });
    styleCells(idx, 0, 0, 3, 1, DOC_RGB.metaLabelBg, 6, 8);
    styleCells(idx, 0, 1, 3, 1, DOC_RGB.white, 6, 8);
  }

  // 3. Style Table 1: Studio & Visual Setup (2x2, total 518 PT)
  if (typeof setupTable.startIndex === 'number') {
    const idx = setupTable.startIndex;
    setColumnWidths(idx, [259, 259]);
    requests.push(
      {
        updateTableRowStyle: {
          tableStartLocation: { index: idx },
          rowIndices: [0],
          tableRowStyle: { tableHeader: true, preventOverflow: true },
          fields: 'tableHeader,preventOverflow',
        },
      },
      {
        updateTableRowStyle: {
          tableStartLocation: { index: idx },
          rowIndices: [1],
          tableRowStyle: { preventOverflow: true },
          fields: 'preventOverflow',
        },
      }
    );
    styleCells(idx, 0, 0, 1, 2, DOC_RGB.headerBg, 6, 9);
    styleCells(idx, 1, 0, 1, 2, DOC_RGB.white, 8, 9);
  }

  // 4. Style Table 2: Second-by-Second Script & Visual Timeline ((N+1)x5, total 518 PT)
  if (typeof timelineTable.startIndex === 'number') {
    const idx = timelineTable.startIndex;
    setColumnWidths(idx, [64, 74, 130, 86, 164]);
    requests.push(
      {
        updateTableRowStyle: {
          tableStartLocation: { index: idx },
          rowIndices: [0],
          tableRowStyle: { tableHeader: true, preventOverflow: true },
          fields: 'tableHeader,preventOverflow',
        },
      },
      {
        updateTableRowStyle: {
          tableStartLocation: { index: idx },
          rowIndices: beats.map((_, i) => i + 1),
          tableRowStyle: { preventOverflow: true },
          fields: 'preventOverflow',
        },
      }
    );
    styleCells(idx, 0, 0, 1, 5, DOC_RGB.headerBg, 7, 7);
    beats.forEach((_, i) => {
      const rowBg = i % 2 === 1 ? DOC_RGB.zebraBg : DOC_RGB.white;
      styleCells(idx, i + 1, 0, 1, 5, rowBg, 7, 7);
    });
  }

  // 5. Style Table 3: Social Caption Box (1x1, total 518 PT)
  if (typeof captionTable.startIndex === 'number') {
    const idx = captionTable.startIndex;
    setColumnWidths(idx, [518]);
    styleCells(idx, 0, 0, 1, 1, DOC_RGB.zebraBg, 10, 12);
  }

  // 6. Collect all cell text fills, then apply in strict DESCENDING startIndex order
  const cellTasks: CellFillTask[] = [];
  const pushCell = (
    tableEl: GoogleDocStructuralElement,
    row: number,
    col: number,
    text: string,
    opts: Omit<CellFillTask, 'index' | 'text'>
  ) => {
    const cellIdx = getCellStartIndex(tableEl, row, col);
    const cleaned = text.trim();
    if (cellIdx === null || !cleaned) return;
    cellTasks.push({ index: cellIdx, text: cleaned, ...opts });
  };

  // Populate Metadata Summary Table
  const targetLengthDisplay = script.targetLength
    ? `${script.targetLength} (${words} spoken words · est. ~${estSec}s)`
    : `~${estSec} seconds (${words} spoken words)`;

  const metaRows: Array<[string, string]> = [
    ['Target Length', targetLengthDisplay],
    ['Category', script.category || 'General Content'],
    ['Episode Goal', script.goal || '—'],
  ];
  metaRows.forEach(([label, value], rowIdx) => {
    pushCell(metaTable, rowIdx, 0, label, {
      fontFamily: 'Plus Jakarta Sans',
      fontSizePt: 9,
      bold: true,
      color: DOC_RGB.cinemaTeal,
    });
    pushCell(metaTable, rowIdx, 1, value, {
      fontFamily: 'Plus Jakarta Sans',
      fontSizePt: 9.5,
      color: DOC_RGB.bodyInk,
      lineSpacing: 118,
    });
  });

  // Populate Studio & Visual Setup Table
  pushCell(setupTable, 0, 0, 'FRAMING & LIGHTING', {
    fontFamily: 'Plus Jakarta Sans',
    fontSizePt: 8.5,
    bold: true,
    color: DOC_RGB.white,
  });
  pushCell(setupTable, 0, 1, 'B-ROLL NEEDED', {
    fontFamily: 'Plus Jakarta Sans',
    fontSizePt: 8.5,
    bold: true,
    color: DOC_RGB.white,
  });
  pushCell(setupTable, 1, 0, script.studioSetup.framingAndLighting || '—', {
    fontFamily: 'Plus Jakarta Sans',
    fontSizePt: 9.5,
    color: DOC_RGB.bodyInk,
    lineSpacing: 120,
  });
  pushCell(setupTable, 1, 1, script.studioSetup.bRollNeeded || '—', {
    fontFamily: 'Plus Jakarta Sans',
    fontSizePt: 9.5,
    color: DOC_RGB.bodyInk,
    lineSpacing: 120,
  });

  // Populate Timeline Table Header
  const timelineHeaders = [
    'TIME',
    'SECTION',
    'VISUAL CUE / B-ROLL',
    'ON-SCREEN TEXT',
    'SPOKEN SCRIPT',
  ];
  timelineHeaders.forEach((heading, colIdx) => {
    pushCell(timelineTable, 0, colIdx, heading, {
      fontFamily: 'Plus Jakarta Sans',
      fontSizePt: 8.5,
      bold: true,
      color: DOC_RGB.white,
    });
  });

  // Populate Timeline Table Rows
  beats.forEach((beat, i) => {
    const row = i + 1;
    pushCell(timelineTable, row, 0, beat.timeSegment || '—', {
      fontFamily: 'JetBrains Mono',
      fontSizePt: 8.5,
      color: DOC_RGB.mutedSlate,
    });
    pushCell(timelineTable, row, 1, beat.section || '—', {
      fontFamily: 'Plus Jakarta Sans',
      fontSizePt: 9,
      bold: true,
      color: DOC_RGB.cinemaTeal,
    });
    pushCell(timelineTable, row, 2, beat.visualCue || '—', {
      fontFamily: 'Plus Jakarta Sans',
      fontSizePt: 9,
      color: DOC_RGB.bodyInk,
      lineSpacing: 118,
    });
    pushCell(timelineTable, row, 3, beat.onScreenText || '—', {
      fontFamily: 'JetBrains Mono',
      fontSizePt: 8.5,
      bold: true,
      color: DOC_RGB.amberAccent,
      lineSpacing: 115,
    });
    pushCell(timelineTable, row, 4, beat.spokenScript || '—', {
      fontFamily: 'Plus Jakarta Sans',
      fontSizePt: 9.5,
      color: DOC_RGB.obsidian,
      lineSpacing: 122,
    });
  });

  // Populate Social Caption Box
  pushCell(captionTable, 0, 0, script.caption || '—', {
    fontFamily: 'Plus Jakarta Sans',
    fontSizePt: 9.5,
    color: DOC_RGB.bodyInk,
    lineSpacing: 125,
    spaceBelowPt: 4,
  });

  // Sort strictly descending by startIndex so every insertion leaves all earlier indices intact
  cellTasks.sort((a, b) => b.index - a.index);

  for (const task of cellTasks) {
    const endIdx = task.index + task.text.length;
    requests.push(
      {
        insertText: {
          location: { index: task.index },
          text: task.text,
        },
      },
      {
        updateTextStyle: {
          range: { startIndex: task.index, endIndex: endIdx },
          textStyle: {
            weightedFontFamily: {
              fontFamily: task.fontFamily,
              weight: task.bold ? 700 : 400,
            },
            fontSize: { magnitude: task.fontSizePt, unit: 'PT' },
            bold: Boolean(task.bold),
            italic: Boolean(task.italic),
            foregroundColor: { color: { rgbColor: task.color } },
          },
          fields: 'weightedFontFamily,fontSize,bold,italic,foregroundColor',
        },
      },
      {
        updateParagraphStyle: {
          range: { startIndex: task.index, endIndex: endIdx },
          paragraphStyle: {
            lineSpacing: task.lineSpacing ?? 115,
            spaceAbove: { magnitude: task.spaceAbovePt ?? 0, unit: 'PT' },
            spaceBelow: { magnitude: task.spaceBelowPt ?? 0, unit: 'PT' },
          },
          fields: 'lineSpacing,spaceAbove,spaceBelow',
        },
      }
    );
  }

  return requests;
}

/**
 * Creates a clean editable ScriptBlueprint draft (`productionStage: 'idea'`).
 * When seriesModeEnabled is false (the default), omits all "Day 31 of 30", "Day 32",
 * and "[Episode Hook Title]" series template leftovers.
 */
export function createBlankBlueprint(
  dayNumber: number = 1,
  seriesTotal: number = 30,
  defaultFraming: string = '',
  options?: {
    seriesModeEnabled?: boolean;
    targetDurationSeconds?: number;
    productionFormat?: ProductionFormat;
  }
): ScriptBlueprint {
  const now = new Date().toISOString();
  const useSeriesMode = options?.seriesModeEnabled === true;
  const targetSec =
    typeof options?.targetDurationSeconds === 'number' && Number.isFinite(options.targetDurationSeconds)
      ? Math.max(15, Math.min(180, Math.round(options.targetDurationSeconds)))
      : 36;

  return {
    id: `script-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    dayNumber,
    seriesTotal,
    title: 'Untitled Script',
    subtitle: '',
    category: 'General',
    targetLength: `~${targetSec} seconds`,
    targetDurationSeconds: targetSec,
    ...(options?.productionFormat ? { productionFormat: options.productionFormat } : {}),
    goal: '',
    productionStage: 'idea',
    studioSetup: {
      framingAndLighting: defaultFraming,
      bRollNeeded: '',
    },
    timeline: [
      {
        id: `beat-${Date.now()}-1`,
        timeSegment: '0:00 – 0:04',
        section: 'Visual Hook',
        visualCue: '',
        onScreenText: '',
        spokenScript: useSeriesMode ? `Day ${dayNumber} of ${seriesTotal}.` : '',
      },
      {
        id: `beat-${Date.now()}-2`,
        timeSegment: '0:04 – 0:07',
        section: 'Retention Hook',
        visualCue: '',
        onScreenText: '',
        spokenScript: '',
      },
      {
        id: `beat-${Date.now()}-3`,
        timeSegment: '0:07 – 0:16',
        section: 'Step 1',
        visualCue: '',
        onScreenText: '',
        spokenScript: '',
      },
      {
        id: `beat-${Date.now()}-4`,
        timeSegment: '0:16 – 0:25',
        section: 'Step 2',
        visualCue: '',
        onScreenText: '',
        spokenScript: '',
      },
      {
        id: `beat-${Date.now()}-5`,
        timeSegment: '0:25 – 0:33',
        section: 'Step 3',
        visualCue: '',
        onScreenText: '',
        spokenScript: '',
      },
      {
        id: `beat-${Date.now()}-6`,
        timeSegment: '0:33 – 0:36',
        section: useSeriesMode ? 'Episodic CTA' : 'Closing CTA',
        visualCue: '',
        onScreenText: '',
        spokenScript: '',
      },
    ],
    caption: '',
    source: 'custom',
    createdAt: now,
    updatedAt: now,
  };
}

/**
 * Normalizes browser MediaRecorder audio MIME strings (e.g., Chrome "audio/webm;codecs=opus",
 * iPhone Safari "audio/mp4;codecs=mp4a.40.2" or "audio/x-m4a") into clean Gemini-accepted MIME types.
 */
export function normalizeAudioMimeType(rawMime?: string): string {
  const base = (rawMime || '').split(';')[0].trim().toLowerCase();
  if (base === 'audio/x-m4a' || base === 'audio/m4a' || base === 'video/mp4') {
    return 'audio/mp4';
  }
  if (base === 'audio/x-wav' || base === 'audio/wave') {
    return 'audio/wav';
  }
  const supported = new Set([
    'audio/webm',
    'audio/mp4',
    'audio/mpeg',
    'audio/mp3',
    'audio/wav',
    'audio/ogg',
    'audio/aac',
    'audio/flac',
  ]);
  return supported.has(base) ? base : 'audio/webm';
}

