import React, { useEffect, useRef, useState } from 'react';
import { aiFetch } from '../utils/aiClientUtils';
import { Mic, Square, Loader2, AlertCircle, X } from 'lucide-react';
import { parseJsonResponse } from '../utils/scriptUtils';
import {
  classifyMicrophoneError,
  DictationStatus,
  extractWebSpeechTranscript,
  SpeechResultLike,
} from '../utils/dictationUtils';
import { useLanguage, useRequireNamespace } from '../i18n/LanguageContext';

interface SpeechRecognitionEventLike {
  results: ArrayLike<SpeechResultLike>;
}

interface SpeechRecognitionErrorEventLike {
  error: string;
  message?: string;
}

interface SpeechRecognitionInstanceLike {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onstart: (() => void) | null;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: ((event: SpeechRecognitionErrorEventLike) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
}

type SpeechRecognitionConstructor = new () => SpeechRecognitionInstanceLike;

interface WindowWithSpeech extends Window {
  SpeechRecognition?: SpeechRecognitionConstructor;
  webkitSpeechRecognition?: SpeechRecognitionConstructor;
}

interface VoiceDictationButtonProps {
  onTranscript: (text: string) => void;
  onStatusChange?: (status: DictationStatus, detail?: string | null) => void;
  label?: string;
  compact?: boolean;
  iconOnly?: boolean;
  subtle?: boolean;
  disabled?: boolean;
  hideInlineError?: boolean;
  className?: string;
}

export const VoiceDictationButton: React.FC<VoiceDictationButtonProps> = ({
  onTranscript,
  onStatusChange,
  label,
  compact = false,
  iconOnly = false,
  subtle = false,
  disabled = false,
  hideInlineError = false,
  className = '',
}) => {
  useRequireNamespace('studio');
  const { t, locale } = useLanguage();
  const resolvedLabel = label ?? t('studio:dictation.defaultLabel');
  const [status, setStatus] = useState<DictationStatus>('idle');
  const [seconds, setSeconds] = useState(0);
  const [error, setError] = useState<string | null>(null);

  const recorderRef = useRef<MediaRecorder | null>(null);
  const recognitionRef = useRef<SpeechRecognitionInstanceLike | null>(null);
  const speechTranscriptRef = useRef<string>('');
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const timerRef = useRef<number | null>(null);

  // Keep latest callbacks in refs so async onstop / onend handlers never fire stale closures
  const onTranscriptRef = useRef(onTranscript);
  onTranscriptRef.current = onTranscript;
  const onStatusChangeRef = useRef(onStatusChange);
  onStatusChangeRef.current = onStatusChange;

  const updateStatus = (next: DictationStatus, detail: string | null = null) => {
    setStatus(next);
    if (next === 'error') {
      setError(detail);
    } else if (next === 'requesting' || next === 'listening' || next === 'transcribing') {
      setError(null);
    }
    onStatusChangeRef.current?.(next, detail);
  };

  const cleanupResources = () => {
    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    recorderRef.current = null;
    if (recognitionRef.current) {
      try {
        recognitionRef.current.onstart = null;
        recognitionRef.current.onresult = null;
        recognitionRef.current.onerror = null;
        recognitionRef.current.onend = null;
      } catch {
        // ignore cleanup error
      }
      recognitionRef.current = null;
    }
  };

  useEffect(() => {
    return () => {
      try {
        recognitionRef.current?.abort();
      } catch {
        // ignore abort error on unmount
      }
      cleanupResources();
    };
  }, []);

  const blobToBase64 = (blob: Blob): Promise<string> =>
    new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onloadend = () => {
        const result = typeof reader.result === 'string' ? reader.result : '';
        const base64 = result.includes(',') ? result.split(',')[1] : result;
        resolve(base64);
      };
      reader.onerror = () => reject(new Error(t('studio:dictation.errorReadAudio')));
      reader.readAsDataURL(blob);
    });

  const checkExplicitMicPermissionDenied = async (): Promise<boolean> => {
    try {
      if (!navigator.permissions?.query) return false;
      const permStatus = await navigator.permissions.query({
        name: 'microphone' as PermissionName,
      });
      return permStatus.state === 'denied';
    } catch {
      return false;
    }
  };

  const startWebSpeechFallback = () => {
    const speechWin = window as unknown as WindowWithSpeech;
    const SpeechCtor = speechWin.SpeechRecognition || speechWin.webkitSpeechRecognition;
    if (!SpeechCtor) {
      updateStatus('error', t('studio:dictation.errorBrowserUnsupported'));
      return;
    }

    try {
      const recognition = new SpeechCtor();
      recognition.continuous = true;
      recognition.interimResults = true;
      recognition.lang = locale || navigator.language || 'en-US';
      speechTranscriptRef.current = '';

      let hadError = false;

      recognition.onstart = () => {
        setSeconds(0);
        updateStatus('listening');
        timerRef.current = window.setInterval(() => {
          setSeconds((s) => s + 1);
        }, 1000);
      };

      recognition.onresult = (event) => {
        const { combinedText } = extractWebSpeechTranscript(event.results);
        if (combinedText) {
          speechTranscriptRef.current = combinedText;
        }
      };

      recognition.onerror = (event) => {
        if (event.error === 'aborted') return;
        hadError = true;
        const classified = classifyMicrophoneError(event);
        cleanupResources();
        updateStatus('error', classified.message);
      };

      recognition.onend = () => {
        if (hadError) return;
        const finalSpoken = speechTranscriptRef.current.trim();
        cleanupResources();
        if (!finalSpoken) {
          updateStatus('error', t('studio:dictation.errorNoSpeechDetected'));
          return;
        }
        updateStatus('transcribing');
        try {
          onTranscriptRef.current(finalSpoken);
          updateStatus('idle');
        } catch (err) {
          const classified = classifyMicrophoneError(err);
          updateStatus('error', classified.message);
        }
      };

      recognitionRef.current = recognition;
      recognition.start();
    } catch (err) {
      cleanupResources();
      const classified = classifyMicrophoneError(err);
      updateStatus('error', classified.message);
    }
  };

  const startRecording = async () => {
    setError(null);
    updateStatus('requesting');

    const isExplicitlyDenied = await checkExplicitMicPermissionDenied();
    if (isExplicitlyDenied) {
      const classified = classifyMicrophoneError({ name: 'NotAllowedError' });
      updateStatus('error', classified.message);
      return;
    }

    const canRecordMedia = Boolean(
      typeof navigator.mediaDevices?.getUserMedia === 'function' &&
        typeof MediaRecorder !== 'undefined'
    );

    if (!canRecordMedia) {
      startWebSpeechFallback();
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;

      const preferredTypes = [
        'audio/webm;codecs=opus',
        'audio/webm',
        'audio/mp4;codecs=mp4a.40.2',
        'audio/mp4',
        'audio/ogg;codecs=opus',
        'audio/ogg',
      ];
      const chosenType =
        typeof MediaRecorder.isTypeSupported === 'function'
          ? preferredTypes.find((t) => MediaRecorder.isTypeSupported(t)) || ''
          : '';

      const recorder = chosenType
        ? new MediaRecorder(stream, { mimeType: chosenType })
        : new MediaRecorder(stream);

      chunksRef.current = [];
      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) {
          chunksRef.current.push(ev.data);
        }
      };

      recorder.onerror = () => {
        cleanupResources();
        updateStatus('error', t('studio:dictation.errorInterrupted'));
      };

      recorder.onstop = async () => {
        const mimeType = recorder.mimeType || chosenType || 'audio/webm';
        const blob = new Blob(chunksRef.current, { type: mimeType });
        cleanupResources();

        if (blob.size < 200) {
          updateStatus('error', t('studio:dictation.errorTooShort'));
          return;
        }

        updateStatus('transcribing');
        try {
          const audioBase64 = await blobToBase64(blob);
          if (!audioBase64 || audioBase64.length < 20) {
            updateStatus('error', t('studio:dictation.errorReadMicAudio'));
            return;
          }

          const res = await aiFetch('/api/audio/transcribe', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ audioBase64, mimeType }),
          });
          const data = await parseJsonResponse<{ transcript?: string; error?: string }>(res);
          if (!res.ok) {
            throw new Error(data.error || t('studio:dictation.errorTranscriptionFailed'));
          }
          const cleanTranscript = typeof data.transcript === 'string' ? data.transcript.trim() : '';
          if (cleanTranscript) {
            onTranscriptRef.current(cleanTranscript);
            updateStatus('idle');
          } else {
            updateStatus('error', t('studio:dictation.errorNoSpeechInRecording'));
          }
        } catch (err) {
          const classified = classifyMicrophoneError(err);
          updateStatus('error', classified.message);
        }
      };

      recorderRef.current = recorder;
      // Avoid timeslice chunking on Safari MP4 recordings so container headers stay intact
      if (chosenType.includes('mp4') || !chosenType) {
        recorder.start();
      } else {
        recorder.start(250);
      }

      setSeconds(0);
      updateStatus('listening');
      timerRef.current = window.setInterval(() => {
        setSeconds((s) => s + 1);
      }, 1000);
    } catch (err) {
      cleanupResources();
      const classified = classifyMicrophoneError(err);
      updateStatus('error', classified.message);
    }
  };

  const stopRecording = () => {
    if (recognitionRef.current) {
      updateStatus('transcribing');
      try {
        recognitionRef.current.stop();
      } catch {
        cleanupResources();
        updateStatus('idle');
      }
      return;
    }

    if (recorderRef.current && recorderRef.current.state !== 'inactive') {
      updateStatus('transcribing');
      recorderRef.current.stop();
    } else {
      cleanupResources();
      updateStatus('idle');
    }
  };

  const isListening = status === 'listening';
  const isTranscribing = status === 'transcribing';
  const isRequesting = status === 'requesting';
  const formattedTime = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;

  const sizeClass = iconOnly
    ? isListening || isTranscribing
      ? 'px-2 py-1 text-[11px]'
      : 'p-1.5'
    : compact
      ? 'px-2.5 py-1.5 text-xs'
      : 'px-3 py-1.5 text-xs';

  const toneClass = isListening
    ? 'bg-[#EF4444]/15 text-[#FCA5A5] border border-[#EF4444]/45 hover:bg-[#EF4444]/25'
    : isTranscribing || isRequesting
      ? 'bg-[#2BB3C0]/15 text-[#7DE3ED] border border-[#2BB3C0]/40'
      : subtle
        ? 'bg-transparent text-[#6D828D] border border-transparent hover:border-[#24353F] hover:bg-[#111B21] hover:text-[#2BB3C0]'
        : 'bg-[#111B21] text-[#D7E2E7] border border-[#24353F] hover:border-[#2BB3C0] hover:text-[#F1F5F6]';

  return (
    <div className={`inline-flex flex-col items-end gap-1.5 shrink-0 ${className}`}>
      <button
        type="button"
        disabled={disabled || isTranscribing || isRequesting}
        onClick={isListening ? stopRecording : startRecording}
        data-dictation-status={status}
        title={
          isListening
            ? t('studio:dictation.listeningTitle')
            : isTranscribing
              ? t('studio:dictation.transcribingTitle')
              : t('studio:dictation.startTitle', { label: resolvedLabel })
        }
        aria-label={
          isListening
            ? t('studio:dictation.listeningAria')
            : isTranscribing
              ? t('studio:dictation.transcribingAria')
              : t('studio:dictation.startTitle', { label: resolvedLabel })
        }
        className={`inline-flex items-center justify-center gap-1.5 rounded-md font-medium transition-colors cursor-pointer disabled:opacity-70 whitespace-nowrap ${sizeClass} ${toneClass}`}
      >
        {isRequesting ? (
          <>
            <Loader2 className="w-3.5 h-3.5 animate-spin text-[#2BB3C0]" />
            {!iconOnly && <span>{t('studio:dictation.allowMic')}</span>}
          </>
        ) : isTranscribing ? (
          <>
            <Loader2 className="w-3.5 h-3.5 animate-spin text-[#2BB3C0]" />
            <span>{t('studio:dictation.transcribing')}</span>
          </>
        ) : isListening ? (
          <>
            <span
              aria-hidden="true"
              className="w-2 h-2 rounded-full bg-[#EF4444] animate-pulse shrink-0"
            />
            <span>{t('studio:dictation.listening')}</span>
            <span className="font-mono tabular-nums text-[11px] opacity-90">{formattedTime}</span>
            <Square className="w-2.5 h-2.5 fill-current ml-0.5" />
          </>
        ) : (
          <>
            <Mic className={`w-3.5 h-3.5 ${subtle ? '' : 'text-[#2BB3C0]'}`} />
            {!iconOnly && <span>{resolvedLabel}</span>}
          </>
        )}
      </button>

      {error && !hideInlineError && (
        <div
          role="alert"
          className="flex items-start gap-1.5 px-2.5 py-1.5 text-[11px] text-[#FCA5A5] bg-[#EF4444]/10 border border-[#EF4444]/30 rounded-md max-w-[280px] text-left leading-snug"
        >
          <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5 text-[#F87171]" />
          <span className="flex-1">{error}</span>
          <button
            type="button"
            aria-label={t('studio:dictation.dismissErrorAria')}
            onClick={() => {
              setError(null);
              updateStatus('idle');
            }}
            className="text-[#FCA5A5]/80 hover:text-[#FCA5A5] cursor-pointer shrink-0"
          >
            <X className="w-3 h-3" />
          </button>
        </div>
      )}
    </div>
  );
};
