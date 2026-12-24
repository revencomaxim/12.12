import React, { useEffect, useRef, useState } from 'react';
import { useLanguage, useRequireNamespace } from '../i18n/LanguageContext';
import { aiFetch, getAiAuthToken, getStoredByokGeminiKey } from '../utils/aiClientUtils';
import {
  CheckCircle2,
  Loader2,
  Mic,
  PhoneCall,
  PhoneOff,
  Radio,
  Send,
  Square,
  Volume2,
  VolumeX,
  Wand2,
} from 'lucide-react';
import { DirectorRolePreset, ReasoningLevel, ScriptBlueprint, StyleDNA } from '../types/script';
import { LiveToolCallPayload, extractLiveErrorMessage } from '../utils/liveVoiceUtils';
import { parseJsonResponse } from '../utils/scriptUtils';
import { ObsidianSelect } from './ObsidianSelect';

export interface VoiceToolExecutionResult {
  ok: boolean;
  summary: string;
  details?: Record<string, unknown>;
}

interface LiveVoicePanelProps {
  rolePreset: DirectorRolePreset;
  activeStyle: StyleDNA;
  activeScript: ScriptBlueprint | null;
  notesCount?: number;
  reasoningLevel?: ReasoningLevel;
  onExecuteStudioTool?: (call: LiveToolCallPayload) => VoiceToolExecutionResult;
  onLiveStatusChange?: (active: boolean) => void;
  endLiveSignal?: number;
}

interface VoiceTurnItem {
  id: string;
  speaker: 'you' | 'director' | 'action';
  text: string;
}

type StudioVoiceOption = 'Fenrir' | 'Kore' | 'Zephyr' | 'Puck';
const STUDIO_VOICES: StudioVoiceOption[] = ['Fenrir', 'Kore', 'Zephyr', 'Puck'];

function int16Base64FromFloat32(input: Float32Array): string {
  const buf = new ArrayBuffer(input.length * 2);
  const view = new DataView(buf);
  for (let i = 0; i < input.length; i++) {
    const s = Math.max(-1, Math.min(1, input[i]));
    view.setInt16(i * 2, s < 0 ? s * 0x8000 : s * 0x7fff, true);
  }
  const bytes = new Uint8Array(buf);
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function float32FromInt16Base64(base64: string): Float32Array {
  const binary = atob(base64);
  const len = Math.floor(binary.length / 2);
  const out = new Float32Array(len);
  for (let i = 0; i < len; i++) {
    const lo = binary.charCodeAt(i * 2);
    const hi = binary.charCodeAt(i * 2 + 1);
    const val = (hi << 8) | lo;
    const signed = val >= 0x8000 ? val - 0x10000 : val;
    out[i] = signed / 32768;
  }
  return out;
}

export const LiveVoicePanel: React.FC<LiveVoicePanelProps> = ({
  rolePreset,
  activeStyle,
  activeScript,
  notesCount = 0,
  reasoningLevel = 'LOW',
  onExecuteStudioTool,
  onLiveStatusChange,
  endLiveSignal = 0,
}) => {
  useRequireNamespace('studio');
  const { t } = useLanguage();
  const [isRecording, setIsRecording] = useState(false);
  const [isSending, setIsSending] = useState(false);
  const [speakReplies, setSpeakReplies] = useState(true);
  const [voiceName, setVoiceName] = useState<StudioVoiceOption>('Fenrir');
  const [textInput, setTextInput] = useState('');
  const [turns, setTurns] = useState<VoiceTurnItem[]>([]);
  const [error, setError] = useState<string | null>(null);

  // Full Duplex Live Call state (gemini-3.8-live WebSocket)
  const [liveCallStatus, setLiveCallStatus] = useState<'idle' | 'connecting' | 'live'>('idle');

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const ttsAudioRef = useRef<HTMLAudioElement | null>(null);
  const executeToolRef = useRef(onExecuteStudioTool);
  const bottomRef = useRef<HTMLDivElement | null>(null);

  // WebSocket Live Call refs
  const liveWsRef = useRef<WebSocket | null>(null);
  const liveMicStreamRef = useRef<MediaStream | null>(null);
  const liveMicCtxRef = useRef<AudioContext | null>(null);
  const livePlayCtxRef = useRef<AudioContext | null>(null);
  const liveNextStartTimeRef = useRef<number>(0);
  const liveScheduledSourcesRef = useRef<Set<AudioBufferSourceNode>>(new Set());

  useEffect(() => {
    executeToolRef.current = onExecuteStudioTool;
  }, [onExecuteStudioTool]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [turns]);

  const stopRecordingHardware = () => {
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      try {
        mediaRecorderRef.current.stop();
      } catch {
        // ignore stop errors
      }
    }
    if (mediaStreamRef.current) {
      mediaStreamRef.current.getTracks().forEach((t) => t.stop());
      mediaStreamRef.current = null;
    }
    setIsRecording(false);
  };

  const stopLiveCall = () => {
    for (const src of liveScheduledSourcesRef.current) {
      try {
        src.stop();
        src.disconnect();
      } catch {
        // ignore
      }
    }
    liveScheduledSourcesRef.current.clear();
    liveNextStartTimeRef.current = 0;

    if (liveWsRef.current) {
      try {
        liveWsRef.current.close();
      } catch {
        // ignore
      }
      liveWsRef.current = null;
    }
    if (liveMicStreamRef.current) {
      liveMicStreamRef.current.getTracks().forEach((t) => t.stop());
      liveMicStreamRef.current = null;
    }
    if (liveMicCtxRef.current) {
      liveMicCtxRef.current.close().catch(() => {});
      liveMicCtxRef.current = null;
    }
    if (livePlayCtxRef.current) {
      livePlayCtxRef.current.close().catch(() => {});
      livePlayCtxRef.current = null;
    }
    setLiveCallStatus('idle');
    onLiveStatusChange?.(false);
  };

  useEffect(() => {
    if (endLiveSignal > 0) {
      stopLiveCall();
    }
  }, [endLiveSignal]);

  useEffect(() => {
    return () => {
      stopRecordingHardware();
      stopLiveCall();
      if (ttsAudioRef.current) {
        ttsAudioRef.current.pause();
        ttsAudioRef.current = null;
      }
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.cancel();
      }
    };
  }, []);

  const speakOutLoud = async (text: string) => {
    if (!speakReplies || !text.trim()) return;
    if (ttsAudioRef.current) {
      ttsAudioRef.current.pause();
      ttsAudioRef.current = null;
    }
    try {
      const res = await aiFetch('/api/audio/tts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text, voiceName }),
      });
      if (res.ok) {
        const data = (await res.json()) as { audioBase64?: string; mimeType?: string };
        if (data.audioBase64) {
          const audio = new Audio(
            `data:${data.mimeType || 'audio/wav'};base64,${data.audioBase64}`
          );
          ttsAudioRef.current = audio;
          await audio.play().catch(() => {});
          return;
        }
      }
    } catch {
      // fallback below
    }

    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        window.speechSynthesis.cancel();
        const utterance = new SpeechSynthesisUtterance(text);
        utterance.rate = 1.04;
        window.speechSynthesis.speak(utterance);
      } catch {
        // ignore browser TTS issues
      }
    }
  };

  const handleToggleLiveCall = async () => {
    if (liveCallStatus !== 'idle') {
      stopLiveCall();
      return;
    }

    setError(null);
    stopRecordingHardware();
    setLiveCallStatus('connecting');

    try {
      if (!navigator.mediaDevices?.getUserMedia) {
        throw new Error('Microphone access is unavailable for hands-free live calls.');
      }

      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          channelCount: 1,
          sampleRate: 16000,
          echoCancellation: true,
          noiseSuppression: true,
        },
      });
      liveMicStreamRef.current = stream;

      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;

      const playCtx = new AudioCtx({ sampleRate: 24000 });
      livePlayCtxRef.current = playCtx;
      liveNextStartTimeRef.current = playCtx.currentTime;

      const wsProto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const wsUrl = `${wsProto}//${window.location.host}/ws/live-director?rolePreset=${encodeURIComponent(rolePreset)}&voiceName=${encodeURIComponent(voiceName)}`;
      const ws = new WebSocket(wsUrl);
      liveWsRef.current = ws;

      const startMicStreaming = () => {
        if (liveMicCtxRef.current || ws.readyState !== WebSocket.OPEN) return;
        const micCtx = new AudioCtx({ sampleRate: 16000 });
        liveMicCtxRef.current = micCtx;
        const source = micCtx.createMediaStreamSource(stream);
        const proc = micCtx.createScriptProcessor(2048, 1, 1);
        proc.onaudioprocess = (ev) => {
          if (ws.readyState !== WebSocket.OPEN) return;
          const samples = ev.inputBuffer.getChannelData(0);
          ws.send(JSON.stringify({ type: 'audio', data: int16Base64FromFloat32(samples) }));
        };
        source.connect(proc);
        proc.connect(micCtx.destination);
      };

      ws.onopen = () => {
        void (async () => {
          const token = await getAiAuthToken();
          const byokKey = getStoredByokGeminiKey();
          if (ws.readyState !== WebSocket.OPEN) return;
          ws.send(
            JSON.stringify({
              type: 'auth',
              ...(token ? { token } : {}),
              ...(byokKey ? { byokKey } : {}),
            })
          );
        })();
      };

      ws.onmessage = (event) => {
        try {
          const msg = JSON.parse(String(event.data || '{}')) as {
            type?: string;
            data?: string;
            text?: string;
            message?: string;
            calls?: LiveToolCallPayload[];
          };

          if (msg.type === 'ready') {
            setLiveCallStatus('live');
            onLiveStatusChange?.(true);
            // Seed studio context immediately once authenticated Live session is ready
            const styleSummary = `Active Style: ${activeStyle.name}. Active Script: ${
              activeScript ? `Day ${activeScript.dayNumber} "${activeScript.title}"` : 'None'
            }. Idea Notes count: ${notesCount}. Greet the creator concisely in 1 short sentence and stay hands-free ready.`;
            if (ws.readyState === WebSocket.OPEN) {
              ws.send(JSON.stringify({ type: 'text', text: styleSummary }));
            }
            startMicStreaming();
          } else if (msg.type === 'notice' && msg.message) {
            setTurns((prev) => [
              ...prev,
              { id: `live-note-${Date.now()}`, speaker: 'action', text: msg.message! },
            ]);
          } else if (msg.type === 'audio' && msg.data && livePlayCtxRef.current) {
            const ctx = livePlayCtxRef.current;
            const pcm = float32FromInt16Base64(msg.data);
            const buf = ctx.createBuffer(1, pcm.length, 24000);
            buf.copyToChannel(new Float32Array(pcm), 0);
            const src = ctx.createBufferSource();
            src.buffer = buf;
            src.connect(ctx.destination);
            const now = ctx.currentTime;
            const startAt = Math.max(now + 0.02, liveNextStartTimeRef.current);
            src.start(startAt);
            liveNextStartTimeRef.current = startAt + buf.duration;
            liveScheduledSourcesRef.current.add(src);
            src.onended = () => liveScheduledSourcesRef.current.delete(src);
          } else if (msg.type === 'interrupted') {
            for (const src of liveScheduledSourcesRef.current) {
              try {
                src.stop();
              } catch {
                // ignore
              }
            }
            liveScheduledSourcesRef.current.clear();
            if (livePlayCtxRef.current) {
              liveNextStartTimeRef.current = livePlayCtxRef.current.currentTime;
            }
          } else if (msg.type === 'input_transcript' && msg.text) {
            setTurns((prev) => [
              ...prev,
              { id: `live-you-${Date.now()}`, speaker: 'you', text: msg.text! },
            ]);
          } else if (msg.type === 'output_transcript' && msg.text) {
            setTurns((prev) => [
              ...prev,
              { id: `live-dir-${Date.now()}`, speaker: 'director', text: msg.text! },
            ]);
          } else if (msg.type === 'tool_call' && Array.isArray(msg.calls)) {
            for (const call of msg.calls) {
              if (executeToolRef.current) {
                const res = executeToolRef.current(call);
                setTurns((prev) => [
                  ...prev,
                  {
                    id: `live-act-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
                    speaker: 'action',
                    text: res.summary,
                  },
                ]);
                if (ws.readyState === WebSocket.OPEN) {
                  ws.send(
                    JSON.stringify({
                      type: 'tool_response',
                      id: call.id,
                      name: call.name,
                      response: res.details || { summary: res.summary },
                    })
                  );
                }
              }
            }
          } else if (msg.type === 'error' && msg.message) {
            setError(msg.message);
          }
        } catch {
          // ignore malformed WS frames
        }
      };

      ws.onerror = () => {
        setError('Live WebSocket connection error — verify server connection or use Push-to-Talk.');
        stopLiveCall();
      };

      ws.onclose = () => {
        stopLiveCall();
      };
    } catch (err) {
      stopLiveCall();
      setError(extractLiveErrorMessage(err, 'Could not start hands-free live call.'));
    }
  };

  const sendVoiceTurn = async (payload: {
    audioBase64?: string;
    mimeType?: string;
    text?: string;
  }) => {
    setIsSending(true);
    setError(null);

    try {
      const styleSummary = `${activeStyle.name}. Voice: ${activeStyle.voiceTone}. Hook: ${activeStyle.hookPattern}.`;
      const activeScriptSummary = activeScript
        ? `Day ${activeScript.dayNumber}: ${activeScript.title} (${activeScript.targetLength}). Goal: ${activeScript.goal}`
        : 'No script open.';

      const history = turns
        .filter((t) => t.speaker !== 'action')
        .slice(-6)
        .map((t) => ({
          role: t.speaker === 'director' ? 'model' : 'user',
          text: t.text,
        }));

      const res = await aiFetch('/api/director/voice-turn', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...payload,
          rolePreset,
          styleSummary,
          activeScriptSummary,
          notesCount,
          reasoningLevel,
          history,
        }),
      });

      const data = await parseJsonResponse<{
        error?: string;
        transcript?: string;
        reply?: string;
        toolCalls?: LiveToolCallPayload[];
      }>(res);
      if (!res.ok) {
        throw new Error(data.error || 'Voice Director could not complete that turn.');
      }

      const newItems: VoiceTurnItem[] = [];
      if (data.transcript) {
        newItems.push({
          id: `you-${Date.now()}`,
          speaker: 'you',
          text: String(data.transcript),
        });
      }

      const calls = Array.isArray(data.toolCalls) ? (data.toolCalls as LiveToolCallPayload[]) : [];
      for (const call of calls) {
        if (executeToolRef.current) {
          const result = executeToolRef.current(call);
          newItems.push({
            id: `act-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            speaker: 'action',
            text: result.summary,
          });
        }
      }

      if (data.reply) {
        const replyStr = String(data.reply);
        newItems.push({
          id: `dir-${Date.now() + 1}`,
          speaker: 'director',
          text: replyStr,
        });
        void speakOutLoud(replyStr);
      }

      setTurns((prev) => [...prev, ...newItems]);
    } catch (err) {
      setError(extractLiveErrorMessage(err, 'Could not reach Voice Director.'));
    } finally {
      setIsSending(false);
    }
  };

  const handleToggleRecording = async () => {
    if (isRecording) {
      if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
        mediaRecorderRef.current.stop();
      }
      return;
    }

    setError(null);
    try {
      if (!navigator.mediaDevices?.getUserMedia) {
        throw new Error('Microphone access is unavailable in this browser. Type a command below instead.');
      }
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      mediaStreamRef.current = stream;
      chunksRef.current = [];

      const preferredMime = MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
        ? 'audio/webm;codecs=opus'
        : MediaRecorder.isTypeSupported('audio/webm')
          ? 'audio/webm'
          : '';
      const recorder = preferredMime
        ? new MediaRecorder(stream, { mimeType: preferredMime })
        : new MediaRecorder(stream);

      recorder.ondataavailable = (evt) => {
        if (evt.data.size > 0) chunksRef.current.push(evt.data);
      };

      recorder.onstop = () => {
        const blob = new Blob(chunksRef.current, {
          type: recorder.mimeType || 'audio/webm',
        });
        stream.getTracks().forEach((t) => t.stop());
        mediaStreamRef.current = null;
        setIsRecording(false);

        if (blob.size < 250) return;

        const reader = new FileReader();
        reader.onloadend = () => {
          const resultStr = typeof reader.result === 'string' ? reader.result : '';
          const commaIdx = resultStr.indexOf(',');
          const base64 = commaIdx >= 0 ? resultStr.slice(commaIdx + 1) : '';
          if (base64) {
            void sendVoiceTurn({
              audioBase64: base64,
              mimeType: blob.type || 'audio/webm',
            });
          }
        };
        reader.readAsDataURL(blob);
      };

      mediaRecorderRef.current = recorder;
      recorder.start();
      setIsRecording(true);
    } catch (err) {
      stopRecordingHardware();
      setError(extractLiveErrorMessage(err, 'Could not start microphone recording.'));
    }
  };

  const handleSubmitText = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = textInput.trim();
    if (!cleaned || isSending) return;
    setTextInput('');
    if (liveCallStatus === 'live' && liveWsRef.current?.readyState === WebSocket.OPEN) {
      liveWsRef.current.send(JSON.stringify({ type: 'text', text: cleaned }));
      setTurns((prev) => [...prev, { id: `you-${Date.now()}`, speaker: 'you', text: cleaned }]);
      return;
    }
    void sendVoiceTurn({ text: cleaned });
  };

  return (
    <div className="bg-[#0D1418] border border-[#1E2E37] rounded-lg p-5 space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-[#1A2830] pb-4">
        <div>
          <p className="text-xs font-mono text-[#2BB3C0]">
            {t('studio:liveVoice.realTimeVoiceSpokenStudioCommands')}
          </p>
          <h2 className="font-display text-2xl font-bold text-[#F1F5F6] mt-0.5">
            {t('studio:liveVoice.voiceDirectorLiveCoDirectorCall')}
          </h2>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <div className="w-36 shrink-0">
            <ObsidianSelect
              size="sm"
              ariaLabel={t('studio:ariaLabels.directorTtsVoice')}
              value={voiceName}
              onChange={(val) => setVoiceName(val as StudioVoiceOption)}
              options={STUDIO_VOICES.map((v) => ({
                value: v,
                label: `Voice: ${v}`,
              }))}
            />
          </div>

          <button
            type="button"
            onClick={() => {
              if (speakReplies) {
                if (ttsAudioRef.current) {
                  ttsAudioRef.current.pause();
                  ttsAudioRef.current = null;
                }
                if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
                  window.speechSynthesis.cancel();
                }
              }
              setSpeakReplies((prev) => !prev);
            }}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-mono rounded-md border transition-colors cursor-pointer ${
              speakReplies
                ? 'bg-[#0C1D22] border-[#2BB3C0]/60 text-[#2BB3C0]'
                : 'bg-[#090F13] border-[#24353F] text-[#8CA0AB]'
            }`}
          >
            {speakReplies ? <Volume2 className="w-3.5 h-3.5" /> : <VolumeX className="w-3.5 h-3.5" />}
            <span>{speakReplies ? 'Gemini TTS: ON' : 'Gemini TTS: OFF'}</span>
          </button>
        </div>
      </div>

      {/* Primary Live Call + Push-to-Talk Recorder Bar */}
      <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3 p-4 bg-[#090F13] border border-[#1E2E37] rounded-lg">
        <button
          type="button"
          data-testid="live-call-toggle-btn"
          onClick={() => void handleToggleLiveCall()}
          className={`inline-flex items-center justify-center gap-2 px-4 py-3 text-sm font-semibold rounded-md transition-colors cursor-pointer shrink-0 ${
            liveCallStatus === 'live'
              ? 'bg-[#EF4444] hover:bg-[#F87171] text-white'
              : liveCallStatus === 'connecting'
                ? 'bg-[#1D2D36] text-[#7DE3ED] border border-[#2BB3C0]/50'
                : 'bg-[#2BB3C0] hover:bg-[#4AD1DF] text-[#070B0E]'
          }`}
        >
          {liveCallStatus === 'connecting' ? (
            <>
              <Loader2 className="w-4 h-4 animate-spin" />
              {t('studio:liveVoice.connectingLiveCall')}
            </>
          ) : liveCallStatus === 'live' ? (
            <>
              <PhoneOff className="w-4 h-4" />
              {t('studio:liveVoice.endHandsFreeCall')}
            </>
          ) : (
            <>
              <PhoneCall className="w-4 h-4" />
              {t('studio:liveVoice.startLiveCall')}
            </>
          )}
        </button>

        <button
          type="button"
          data-testid="voice-record-btn"
          disabled={isSending || liveCallStatus !== 'idle'}
          onClick={handleToggleRecording}
          className={`inline-flex items-center justify-center gap-2 px-4 py-3 text-sm font-semibold rounded-md transition-colors cursor-pointer shrink-0 disabled:opacity-45 ${
            isRecording
              ? 'bg-[#DC3545] hover:bg-[#E54B5A] text-white'
              : 'bg-[#38bdf8] hover:bg-[#38bdf8] text-[#070B0E]'
          }`}
        >
          {isSending ? (
            <>
              <Loader2 className="w-4 h-4 animate-spin" />
              {t('studio:liveVoice.processingTake')}
            </>
          ) : isRecording ? (
            <>
              <Square className="w-4 h-4" />
              {t('studio:liveVoice.stopSend')}
            </>
          ) : (
            <>
              <Mic className="w-4 h-4" />
              {t('studio:liveVoice.pushToTalk')}
            </>
          )}
        </button>

        <div className="text-xs text-[#8CA0AB] leading-relaxed">
          {liveCallStatus === 'live' ? (
            <span className="inline-flex items-center gap-1.5 text-[#2BB3C0] font-medium">
              <Radio className="w-3.5 h-3.5 animate-pulse" />
              {t('studio:liveVoice.fullDuplexStreamingActiveSpeakNaturally')}
            </span>
          ) : isRecording ? (
            <span className="text-[#38bdf8] font-medium">
              {t('studio:liveVoice.recordingMicrophoneAudioClickLdquoStop')}
            </span>
          ) : (
            <span>
              {t('studio:liveVoice.handsFreeCallsSaveIdeaNotes')}
            </span>
          )}
        </div>
      </div>

      {error && (
        <div className="p-3 bg-[#241313] border border-[#6E2C2C] rounded-md text-xs text-[#F7B4B4]">
          {error}
        </div>
      )}

      {/* Transcript & Studio Action Log */}
      <div className="bg-[#090F13] border border-[#1E2E37] rounded-md p-4 min-h-[220px] max-h-[380px] overflow-y-auto space-y-3">
        {turns.length === 0 ? (
          <div className="py-8 text-center space-y-2">
            <Wand2 className="w-6 h-6 text-[#2BB3C0] mx-auto opacity-80" />
            <p className="text-sm text-[#D7E2E7]">{t('studio:liveVoice.handsFreeDirectorReady')}</p>
            <p className="text-xs text-[#7D939E] max-w-md mx-auto">
              {t('studio:liveVoice.startARealTimeConversationalCall')}
            </p>
          </div>
        ) : (
          turns.map((item) => (
            <div
              key={item.id}
              className={`rounded-md px-3.5 py-2.5 text-sm leading-relaxed ${
                item.speaker === 'action'
                  ? 'bg-[#0C1D22] border border-[#2BB3C0]/40 text-[#9FE6EE] flex items-center gap-2 text-xs font-mono'
                  : item.speaker === 'you'
                    ? 'bg-[#121D24] border border-[#24353F] text-[#F1F5F6] ml-6'
                    : 'bg-[#0D1418] border border-[#1E2E37] text-[#E2EBEE] mr-6'
              }`}
            >
              {item.speaker === 'action' ? (
                <>
                  <CheckCircle2 className="w-3.5 h-3.5 text-[#2BB3C0] shrink-0" />
                  <span>{item.text}</span>
                </>
              ) : (
                <div>
                  <span className="block text-[10px] font-mono uppercase tracking-wider text-[#7D939E] mb-1">
                    {item.speaker === 'you' ? t('studio:auto.you') : t('studio:auto.geminiDirector')}
                  </span>
                  <p className="whitespace-pre-wrap">{item.text}</p>
                </div>
              )}
            </div>
          ))
        )}
        <div ref={bottomRef} />
      </div>

      {/* Text Command Input */}
      <form onSubmit={handleSubmitText} className="flex items-center gap-2">
        <input
          type="text"
          value={textInput}
          onChange={(e) => setTextInput(e.target.value)}
          disabled={isSending}
          placeholder={t('studio:liveVoice.orTypeAStudioCommandE')}
          className="flex-1 px-3.5 py-2.5 bg-[#070B0E] border border-[#24353F] rounded-md text-sm text-[#F1F5F6] placeholder-[#5A707C] focus:outline-none focus:border-[#2BB3C0]"
        />
        <button
          type="submit"
          disabled={!textInput.trim() || isSending}
          aria-label={t('studio:liveVoice.sendDirectorCommand')}
          className="inline-flex items-center gap-1.5 px-4 py-2.5 text-xs font-semibold text-[#070B0E] bg-[#2BB3C0] hover:bg-[#3CC8D6] disabled:opacity-50 rounded-md transition-colors cursor-pointer"
        >
          <Send className="w-3.5 h-3.5" />
          {t('studio:liveVoice.send')}
        </button>
      </form>
    </div>
  );
};
