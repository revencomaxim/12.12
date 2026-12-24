import type { TimelineBeat } from '../types/script';
import { parseBeatDurationSeconds } from './workflowUtils';

export type TeleprompterFontSize = 'md' | 'lg' | 'xl';
export type TeleprompterWpmPreset = 120 | 150 | 180;
export type TeleprompterEyeLine = 'lens-top' | 'center';
export type TeleprompterCountdownPreset = 0 | 3 | 5;
export type TeleprompterReadMode = 'beat-cards' | 'continuous-scroll';

export interface TeleprompterPreferences {
  fontSize: TeleprompterFontSize;
  wpm: TeleprompterWpmPreset;
  eyeLine: TeleprompterEyeLine;
  countdownSec: TeleprompterCountdownPreset;
  mirrorHorizontal: boolean;
  readMode: TeleprompterReadMode;
}

export interface BeatTakeRecord {
  takesCount: number;
  nailed: boolean;
}

export type BeatTakeMap = Record<string, BeatTakeRecord>;

export interface SpokenDeliveryToken {
  kind: 'text' | 'cue' | 'emphasis';
  value: string;
}

export interface FilmingSessionReadiness {
  totalBeats: number;
  nailedBeats: number;
  totalTakes: number;
  estimatedTotalSeconds: number;
  completionPct: number;
}

export const TELEPROMPTER_PREFS_KEY = 'youtumax_teleprompter_prefs_v1';
export const FILMING_TAKES_STORAGE_PREFIX = 'youtumax_filming_takes_v1:';

export const DEFAULT_TELEPROMPTER_PREFS: TeleprompterPreferences = {
  fontSize: 'lg',
  wpm: 150,
  eyeLine: 'lens-top',
  countdownSec: 3,
  mirrorHorizontal: false,
  readMode: 'beat-cards',
};

export const WPM_PRESETS: TeleprompterWpmPreset[] = [120, 150, 180];
export const COUNTDOWN_PRESETS: TeleprompterCountdownPreset[] = [0, 3, 5];

export function readTeleprompterPreferences(storage?: Storage | null): TeleprompterPreferences {
  const store = storage ?? (typeof window !== 'undefined' ? window.localStorage : null);
  if (!store) return { ...DEFAULT_TELEPROMPTER_PREFS };
  try {
    const raw = store.getItem(TELEPROMPTER_PREFS_KEY);
    if (!raw) return { ...DEFAULT_TELEPROMPTER_PREFS };
    const parsed = JSON.parse(raw) as Partial<TeleprompterPreferences>;
    return {
      fontSize:
        parsed.fontSize === 'md' || parsed.fontSize === 'lg' || parsed.fontSize === 'xl'
          ? parsed.fontSize
          : DEFAULT_TELEPROMPTER_PREFS.fontSize,
      wpm:
        parsed.wpm === 120 || parsed.wpm === 150 || parsed.wpm === 180
          ? parsed.wpm
          : DEFAULT_TELEPROMPTER_PREFS.wpm,
      eyeLine:
        parsed.eyeLine === 'lens-top' || parsed.eyeLine === 'center'
          ? parsed.eyeLine
          : DEFAULT_TELEPROMPTER_PREFS.eyeLine,
      countdownSec:
        parsed.countdownSec === 0 || parsed.countdownSec === 3 || parsed.countdownSec === 5
          ? parsed.countdownSec
          : DEFAULT_TELEPROMPTER_PREFS.countdownSec,
      mirrorHorizontal: Boolean(parsed.mirrorHorizontal),
      readMode:
        parsed.readMode === 'beat-cards' || parsed.readMode === 'continuous-scroll'
          ? parsed.readMode
          : DEFAULT_TELEPROMPTER_PREFS.readMode,
    };
  } catch {
    return { ...DEFAULT_TELEPROMPTER_PREFS };
  }
}

export function writeTeleprompterPreferences(
  prefs: TeleprompterPreferences,
  storage?: Storage | null
): TeleprompterPreferences {
  const store = storage ?? (typeof window !== 'undefined' ? window.localStorage : null);
  if (store) {
    try {
      store.setItem(TELEPROMPTER_PREFS_KEY, JSON.stringify(prefs));
    } catch {
      // ignore storage quota errors
    }
  }
  return prefs;
}

export function readBeatTakeMap(sessionKey: string, storage?: Storage | null): BeatTakeMap {
  if (!sessionKey) return {};
  const store = storage ?? (typeof window !== 'undefined' ? window.localStorage : null);
  if (!store) return {};
  try {
    const raw = store.getItem(`${FILMING_TAKES_STORAGE_PREFIX}${sessionKey}`);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, Partial<BeatTakeRecord>>;
    const normalized: BeatTakeMap = {};
    for (const [k, v] of Object.entries(parsed || {})) {
      if (!v || typeof v !== 'object') continue;
      normalized[k] = {
        takesCount: Math.max(0, Math.round(Number(v.takesCount) || 0)),
        nailed: Boolean(v.nailed),
      };
    }
    return normalized;
  } catch {
    return {};
  }
}

export function writeBeatTakeMap(
  sessionKey: string,
  map: BeatTakeMap,
  storage?: Storage | null
): BeatTakeMap {
  if (!sessionKey) return map;
  const store = storage ?? (typeof window !== 'undefined' ? window.localStorage : null);
  if (store) {
    try {
      store.setItem(`${FILMING_TAKES_STORAGE_PREFIX}${sessionKey}`, JSON.stringify(map));
    } catch {
      // ignore storage quota errors
    }
  }
  return map;
}

/**
 * Counts actual speakable words (excluding bracketed delivery cues like [PAUSE]).
 */
const TELEPROMPTER_WORD_TOKEN_RE = /[\p{L}\p{N}]+(?:['’-][\p{L}\p{N}]+)*/gu;

export function countSpeakableWords(spokenText: string): number {
  const cleaned = (spokenText || '')
    .replace(/\[[^\]]+\]/g, ' ')
    .replace(/\*\*/g, '')
    .trim();
  if (!cleaned) return 0;
  return (cleaned.match(TELEPROMPTER_WORD_TOKEN_RE) || []).length;
}

/**
 * Computes realistic speaking duration (in seconds) for a beat given the creator's chosen WPM.
 * Falls back cleanly to the beat's timeSegment duration when spoken text is empty (pure B-roll).
 */
export function computeBeatTargetSeconds(
  spokenText: string,
  timeSegment: string | undefined,
  wpm: TeleprompterWpmPreset
): number {
  const wordCount = countSpeakableWords(spokenText);
  if (wordCount === 0) {
    return Math.max(2, parseBeatDurationSeconds(timeSegment || ''));
  }
  const safeWpm = Math.max(90, Math.min(240, wpm));
  const rawSeconds = (wordCount / safeWpm) * 60;
  // Add gentle 0.6s breath buffer for delivery cues like [PAUSE]
  const pauseCueCount = (spokenText.match(/\[[^\]]+\]/g) || []).length;
  const total = rawSeconds + pauseCueCount * 0.6;
  return Math.max(2, Math.round(total * 10) / 10);
}

/**
 * Calibrated vertical scroll velocity (px/sec) for Continuous Teleprompter Mode.
 */
export function computeScrollSpeedPxPerSec(
  wpm: TeleprompterWpmPreset,
  fontSize: TeleprompterFontSize
): number {
  const baseByFont: Record<TeleprompterFontSize, number> = {
    md: 36,
    lg: 48,
    xl: 60,
  };
  const wpmRatio = wpm / 150;
  return Math.round(baseByFont[fontSize] * wpmRatio);
}

/**
 * Splits spoken teleprompter copy into plain text, [DELIVERY CUES], and **emphasized** spans
 * so creators spot pauses and vocal punches at a glance near the camera lens.
 */
export function parseSpokenDeliveryTokens(text: string): SpokenDeliveryToken[] {
  const source = text || '';
  if (!source.trim()) return [];
  const tokens: SpokenDeliveryToken[] = [];
  const regex = /(\[[^\]\n]{1,36}\]|\*\*[^*\n]{1,80}\*\*)/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = regex.exec(source)) !== null) {
    if (match.index > lastIndex) {
      tokens.push({ kind: 'text', value: source.slice(lastIndex, match.index) });
    }
    const raw = match[0];
    if (raw.startsWith('[') && raw.endsWith(']')) {
      tokens.push({ kind: 'cue', value: raw.slice(1, -1).trim() });
    } else if (raw.startsWith('**') && raw.endsWith('**')) {
      tokens.push({ kind: 'emphasis', value: raw.slice(2, -2).trim() });
    } else {
      tokens.push({ kind: 'text', value: raw });
    }
    lastIndex = regex.lastIndex;
  }

  if (lastIndex < source.length) {
    tokens.push({ kind: 'text', value: source.slice(lastIndex) });
  }

  return tokens.filter((t) => t.value.length > 0);
}

/**
 * Records a fresh take attempt for a beat (used by the 1-tap "Retake (3s)" button).
 */
export function incrementBeatTake(map: BeatTakeMap, beatId: string): BeatTakeMap {
  const current = map[beatId] || { takesCount: 1, nailed: false };
  return {
    ...map,
    [beatId]: {
      takesCount: Math.max(1, current.takesCount) + 1,
      nailed: false,
    },
  };
}

/**
 * Marks a beat's take as nailed (ensuring takesCount is at least 1).
 */
export function markBeatNailed(map: BeatTakeMap, beatId: string, nailed = true): BeatTakeMap {
  const current = map[beatId] || { takesCount: 0, nailed: false };
  return {
    ...map,
    [beatId]: {
      takesCount: nailed ? Math.max(1, current.takesCount) : current.takesCount,
      nailed,
    },
  };
}

/**
 * Summarizes live shoot progress across all beats in the teleprompter session.
 */
export function computeSessionReadinessSummary(
  beats: TimelineBeat[],
  takeMap: BeatTakeMap,
  wpm: TeleprompterWpmPreset
): FilmingSessionReadiness {
  const totalBeats = beats.length;
  let nailedBeats = 0;
  let totalTakes = 0;
  let estimatedTotalSeconds = 0;

  for (const beat of beats) {
    const rec = takeMap[beat.id];
    if (rec?.nailed) nailedBeats += 1;
    if (rec?.takesCount) totalTakes += rec.takesCount;
    const spoken = beat.spokenScript || beat.voiceover || '';
    estimatedTotalSeconds += computeBeatTargetSeconds(spoken, beat.timeSegment, wpm);
  }

  const completionPct =
    totalBeats > 0 ? Math.min(100, Math.round((nailedBeats / totalBeats) * 100)) : 0;

  return {
    totalBeats,
    nailedBeats,
    totalTakes,
    estimatedTotalSeconds: Math.round(estimatedTotalSeconds),
    completionPct,
  };
}

export function formatDurationClock(totalSeconds: number): string {
  const safe = Math.max(0, Math.round(totalSeconds));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${mins}:${String(secs).padStart(2, '0')}`;
}
