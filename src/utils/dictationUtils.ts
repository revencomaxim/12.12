export type DictationStatus = 'idle' | 'requesting' | 'listening' | 'transcribing' | 'error';

export type DictationErrorCode =
  | 'permission-denied'
  | 'no-microphone'
  | 'mic-busy'
  | 'unsupported'
  | 'recording-too-short'
  | 'no-speech'
  | 'network'
  | 'transcription-failed';

export interface DictationErrorInfo {
  code: DictationErrorCode;
  message: string;
}

export interface SpeechResultAlternativeLike {
  transcript?: string;
}

export interface SpeechResultLike {
  isFinal: boolean;
  length?: number;
  0?: SpeechResultAlternativeLike;
}

/**
 * Classifies getUserMedia / MediaRecorder / Web Speech API errors into explicit,
 * user-actionable messages (especially browser microphone permission denials).
 */
export function classifyMicrophoneError(error: unknown): DictationErrorInfo {
  const errObj = typeof error === 'object' && error !== null ? (error as Record<string, unknown>) : null;
  const name = typeof errObj?.name === 'string' ? errObj.name : '';
  const speechError = typeof errObj?.error === 'string' ? errObj.error : '';
  const message =
    error instanceof Error
      ? error.message
      : typeof errObj?.message === 'string'
        ? errObj.message
        : String(error ?? '');
  const lower = `${name} ${speechError} ${message}`.toLowerCase();

  if (
    name === 'NotAllowedError' ||
    name === 'PermissionDeniedError' ||
    speechError === 'not-allowed' ||
    speechError === 'service-not-allowed' ||
    lower.includes('permission denied') ||
    lower.includes('not allowed')
  ) {
    return {
      code: 'permission-denied',
      message:
        'Microphone permission was denied. Click the lock or site-settings icon in your browser address bar, set Microphone to Allow, and try dictating again.',
    };
  }

  if (
    name === 'NotFoundError' ||
    name === 'DevicesNotFoundError' ||
    speechError === 'audio-capture' ||
    lower.includes('requested device not found')
  ) {
    return {
      code: 'no-microphone',
      message: 'No microphone was found. Connect or select a microphone in your device settings and try again.',
    };
  }

  if (name === 'NotReadableError' || name === 'TrackStartError') {
    return {
      code: 'mic-busy',
      message: 'Your microphone is busy in another app or browser tab. Close the other app and try again.',
    };
  }

  if (name === 'SecurityError' || lower.includes('secure context') || lower.includes('https')) {
    return {
      code: 'unsupported',
      message: 'Microphone dictation requires a secure HTTPS connection with microphone access allowed.',
    };
  }

  if (speechError === 'no-speech') {
    return {
      code: 'no-speech',
      message: 'No speech was detected. Speak clearly near your microphone and try again.',
    };
  }

  if (speechError === 'network' || lower.includes('failed to fetch') || lower.includes('networkerror')) {
    return {
      code: 'network',
      message: 'Network error while transcribing your audio. Check your connection and try again.',
    };
  }

  return {
    code: 'transcription-failed',
    message:
      message && message !== '[object Object]'
        ? message
        : 'Could not transcribe that recording. Please try dictating again.',
  };
}

/**
 * Safely extracts finalized and interim transcripts from a Web Speech API SpeechRecognitionResultList
 * without crashing on empty alternatives or duplicating repeated finalized chunks.
 */
export function extractWebSpeechTranscript(
  results: ArrayLike<SpeechResultLike> | null | undefined
): { finalText: string; interimText: string; combinedText: string } {
  if (!results || typeof results.length !== 'number') {
    return { finalText: '', interimText: '', combinedText: '' };
  }

  const finalParts: string[] = [];
  const interimParts: string[] = [];

  for (let i = 0; i < results.length; i++) {
    const item = results[i];
    const raw = item?.[0]?.transcript;
    if (typeof raw !== 'string') continue;
    const cleaned = raw.replace(/\s+/g, ' ').trim();
    if (!cleaned) continue;

    if (item.isFinal) {
      // Prevent mobile Safari/Chrome Web Speech from duplicating consecutive identical final segments
      if (finalParts[finalParts.length - 1]?.toLowerCase() !== cleaned.toLowerCase()) {
        finalParts.push(cleaned);
      }
    } else {
      interimParts.push(cleaned);
    }
  }

  const finalText = finalParts.join(' ').trim();
  const interimText = interimParts.join(' ').trim();
  const combinedText = [finalText, interimText].filter(Boolean).join(' ').trim();
  return { finalText, interimText, combinedText };
}

/**
 * Cleans and merges an incoming spoken transcript onto existing text without
 * double spaces, control characters, or accidental duplicate trailing phrases.
 */
export function mergeTranscriptText(existing: string, incoming: string): string {
  const cleanIncoming = (incoming || '')
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '')
    .replace(/\s+/g, ' ')
    .trim();

  if (!cleanIncoming) {
    return existing;
  }

  const cleanExisting = (existing || '').trimEnd();
  if (!cleanExisting) {
    return cleanIncoming;
  }

  // Guard against accidental duplicate submission of the exact ending phrase
  if (cleanExisting.toLowerCase().endsWith(cleanIncoming.toLowerCase())) {
    return cleanExisting;
  }

  const needsSpace = !/[\s(\[\-"'“‘]$/.test(cleanExisting);
  return `${cleanExisting}${needsSpace ? ' ' : ''}${cleanIncoming}`;
}
