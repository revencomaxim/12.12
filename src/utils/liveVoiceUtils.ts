import type {
  IdeaNoteCategory,
  ReminderPreset,
} from '../types/script.ts';

export type StudioTabId =
  | 'home'
  | 'brainstorm'
  | 'notes'
  | 'studio'
  | 'storyboard'
  | 'scenes'
  | 'carousels'
  | 'analyzer'
  | 'director'
  | 'sound'
  | 'library';

export const VALID_STUDIO_TABS: readonly StudioTabId[] = [
  'home',
  'brainstorm',
  'notes',
  'studio',
  'storyboard',
  'scenes',
  'carousels',
  'analyzer',
  'director',
  'sound',
  'library',
] as const;

export const VALID_VOICE_NOTE_CATEGORIES: readonly IdeaNoteCategory[] = [
  'film-idea',
  'hook',
  'b-roll',
  'gear-edit',
  'spark',
] as const;

export const VALID_VOICE_REMINDER_PRESETS: readonly ReminderPreset[] = [
  'none',
  '1h',
  '3h',
  'tomorrow_9am',
  '3d',
  'auto_24h',
] as const;

export interface LiveToolCallPayload {
  id: string;
  name: string;
  args: Record<string, unknown>;
}

export interface LiveToolResponsePayload {
  id: string;
  name: string;
  response: Record<string, unknown>;
}

/**
 * Extracts a clean, human-readable error string from Errors, WebSocket ErrorEvents,
 * CloseEvents, or arbitrary API error objects. Never returns "[object Object]".
 */
export function extractLiveErrorMessage(err: unknown, fallback = 'Live voice connection error.'): string {
  if (!err) return fallback;
  if (typeof err === 'string') {
    const trimmed = err.trim();
    return trimmed && trimmed !== '[object Object]' ? trimmed : fallback;
  }
  if (err instanceof Error) {
    return err.message && err.message !== '[object Object]' ? err.message : fallback;
  }
  if (typeof err === 'object') {
    const obj = err as Record<string, unknown>;
    if (typeof obj.message === 'string' && obj.message.trim() && obj.message !== '[object Object]') {
      return obj.message.trim();
    }
    if (obj.error instanceof Error && obj.error.message) {
      return obj.error.message;
    }
    if (obj.error && typeof obj.error === 'object') {
      const nested = obj.error as Record<string, unknown>;
      if (typeof nested.message === 'string' && nested.message.trim()) {
        return nested.message.trim();
      }
    }
    if (typeof obj.reason === 'string' && obj.reason.trim()) {
      return obj.reason.trim();
    }
    if (typeof obj.code === 'number') {
      return `Live voice closed (code ${obj.code}).`;
    }
  }
  return fallback;
}

/**
 * Downsamples Float32 PCM audio from any browser hardware sample rate (e.g., 48kHz / 44.1kHz)
 * to 16-bit little-endian PCM at 16kHz (required by Gemini Live API) and returns raw Int16Array.
 */
export function downsampleFloat32ToInt16(
  input: Float32Array,
  inputSampleRate: number,
  targetSampleRate = 16000
): Int16Array {
  if (input.length === 0) return new Int16Array(0);
  const safeInputRate =
    Number.isFinite(inputSampleRate) && inputSampleRate > 0 ? inputSampleRate : targetSampleRate;

  let resampled: Float32Array;
  if (Math.abs(safeInputRate - targetSampleRate) < 1) {
    resampled = input;
  } else {
    const ratio = safeInputRate / targetSampleRate;
    const outputLength = Math.max(1, Math.floor(input.length / ratio));
    resampled = new Float32Array(outputLength);
    for (let i = 0; i < outputLength; i++) {
      const start = Math.floor(i * ratio);
      const end = Math.min(input.length, Math.max(start + 1, Math.floor((i + 1) * ratio)));
      let sum = 0;
      for (let j = start; j < end; j++) {
        sum += input[j];
      }
      resampled[i] = sum / (end - start);
    }
  }

  const int16 = new Int16Array(resampled.length);
  for (let i = 0; i < resampled.length; i++) {
    const s = Math.max(-1, Math.min(1, resampled[i]));
    int16[i] = s < 0 ? Math.round(s * 0x8000) : Math.round(s * 0x7fff);
  }
  return int16;
}

export function int16ToBase64(int16: Int16Array): string {
  const bytes = new Uint8Array(int16.buffer, int16.byteOffset, int16.byteLength);
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.byteLength; i += chunkSize) {
    const slice = bytes.subarray(i, Math.min(i + chunkSize, bytes.byteLength));
    binary += String.fromCharCode(...slice);
  }
  return btoa(binary);
}

export function downsampleFloat32ToPcm16Base64(
  input: Float32Array,
  inputSampleRate: number,
  targetSampleRate = 16000
): string {
  return int16ToBase64(downsampleFloat32ToInt16(input, inputSampleRate, targetSampleRate));
}

export function base64Pcm16ToFloat32(base64: string): Float32Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  const int16 = new Int16Array(bytes.buffer);
  const float32 = new Float32Array(int16.length);
  for (let i = 0; i < int16.length; i++) {
    float32[i] = int16[i] / 0x8000;
  }
  return float32;
}

export function sanitizeStudioTab(raw: unknown): StudioTabId | null {
  if (typeof raw !== 'string') return null;
  const cleaned = raw.trim().toLowerCase();
  const aliases: Record<string, StudioTabId> = {
    home: 'home',
    today: 'home',
    dashboard: 'home',
    calendar: 'home',
    plan: 'home',
    brainstorm: 'brainstorm',
    ideas: 'brainstorm',
    notes: 'notes',
    'idea-notes': 'notes',
    studio: 'studio',
    scripts: 'studio',
    'script-studio': 'studio',
    storyboard: 'storyboard',
    board: 'storyboard',
    'production-board': 'storyboard',
    scenes: 'scenes',
    'scene-director': 'scenes',
    '3d-map': 'scenes',
    'gym-map': 'scenes',
    locations: 'scenes',
    carousels: 'carousels',
    carousel: 'carousels',
    analyzer: 'analyzer',
    'video-analyzer': 'analyzer',
    director: 'director',
    'ai-director': 'director',
    sound: 'sound',
    music: 'sound',
    library: 'library',
    vault: 'library',
    docs: 'library',
  };
  const mapped = aliases[cleaned];
  return mapped && VALID_STUDIO_TABS.includes(mapped) ? mapped : null;
}

export function sanitizeVoiceNoteCategory(raw: unknown): IdeaNoteCategory {
  if (typeof raw === 'string') {
    const cleaned = raw.trim().toLowerCase() as IdeaNoteCategory;
    if (VALID_VOICE_NOTE_CATEGORIES.includes(cleaned)) {
      return cleaned;
    }
  }
  return 'film-idea';
}

export function sanitizeVoiceReminderPreset(raw: unknown): ReminderPreset {
  if (typeof raw === 'string') {
    const cleaned = raw.trim().toLowerCase();
    const aliases: Record<string, ReminderPreset> = {
      none: 'none',
      '1h': '1h',
      '1 hour': '1h',
      '3h': '3h',
      tonight: '3h',
      '3 hours': '3h',
      tomorrow: 'tomorrow_9am',
      tomorrow_9am: 'tomorrow_9am',
      'tomorrow morning': 'tomorrow_9am',
      '3d': '3d',
      '3 days': '3d',
      auto_24h: 'auto_24h',
    };
    if (aliases[cleaned]) {
      return aliases[cleaned];
    }
    if (VALID_VOICE_REMINDER_PRESETS.includes(cleaned as ReminderPreset)) {
      return cleaned as ReminderPreset;
    }
  }
  return 'none';
}
