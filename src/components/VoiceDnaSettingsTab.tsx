import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  Brain,
  Check,
  ChevronDown,
  ChevronUp,
  Edit3,
  FileAudio,
  Loader2,
  Mic,
  Pin,
  Plus,
  RotateCcw,
  Shuffle,
  Smartphone,
  Sparkles,
  Square,
  Trash2,
  Upload,
  Volume2,
  X,
} from 'lucide-react';
import { aiFetch, getActiveRoutingProfileId } from '../utils/aiClientUtils';
import { ObsidianSelect } from './ObsidianSelect';
import {
  MAX_CREATOR_MEMORY_RULES,
  MAX_CREATOR_MEMORY_WORDS,
  countCreatorMemoryRules,
  countCreatorMemoryWords,
  createEmptyCreatorMemoryStore,
  mergeCreatorMemoryDeterministic,
  rulesAreConflicting,
  sanitizeCreatorMemoryStore,
  type CreatorMemoryCategory,
  type CreatorMemoryRule,
  type CreatorMemoryStore,
} from '../utils/creatorMemoryUtils';
import {
  PERMANENT_ANTI_SLOP_BAN_LIST,
  VOICE_DNA_BONUS_PROMPTS,
  VOICE_DNA_MAX_WPM,
  VOICE_DNA_MIN_WPM,
  VOICE_DNA_STEP1_PROMPTS,
  clampVoiceDnaWpm,
  mergePermanentBanList,
  type VoiceDnaPreviewResult,
  type VoiceDnaProfile,
} from '../utils/voiceDnaUtils';

interface VoiceDnaSettingsTabProps {
  voiceDna: VoiceDnaProfile | null;
  onUpdateVoiceDna: (next: VoiceDnaProfile | null) => void;
  creatorNiche?: string;
  creatorMemory?: CreatorMemoryStore | null;
  onUpdateCreatorMemory?: (next: CreatorMemoryStore) => void;
}

type ClipSlotId = 'step1' | 'opinion' | 'teaching';

interface RecordedClip {
  blob: Blob;
  url: string;
  mimeType: string;
  durationSec: number;
  promptText: string;
  stepLabel: string;
  fileName?: string;
}

function formatTimer(seconds: number): string {
  const safe = Math.max(0, Math.floor(seconds));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${mins}:${String(secs).padStart(2, '0')}`;
}

function pickSupportedRecorderMime(): string {
  if (typeof MediaRecorder === 'undefined') return 'audio/webm';
  const candidates = [
    'audio/webm;codecs=opus',
    'audio/webm',
    'audio/mp4',
    'audio/ogg;codecs=opus',
  ];
  for (const mime of candidates) {
    try {
      if (MediaRecorder.isTypeSupported(mime)) return mime;
    } catch {
      // continue
    }
  }
  return '';
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const base64 = result.includes(',') ? result.split(',').pop() || '' : result;
      resolve(base64);
    };
    reader.onerror = () => reject(new Error('Failed to read audio recording.'));
    reader.readAsDataURL(blob);
  });
}

const PERMANENT_BAN_SET = new Set(PERMANENT_ANTI_SLOP_BAN_LIST.map((w) => w.toLowerCase()));

export const VoiceDnaSettingsTab: React.FC<VoiceDnaSettingsTabProps> = ({
  voiceDna,
  onUpdateVoiceDna,
  creatorNiche = '',
  creatorMemory = null,
  onUpdateCreatorMemory,
}) => {
  // Show recorder flow when no profile exists OR user clicked "Re-record Test"
  const [isRecordingFlowOpen, setIsRecordingFlowOpen] = useState<boolean>(() => !voiceDna);
  const [step1PromptIdx, setStep1PromptIdx] = useState<number>(0);
  const [showBonusPrompts, setShowBonusPrompts] = useState<boolean>(false);
  const [showFallbackPanel, setShowFallbackPanel] = useState<boolean>(false);
  const [fallbackTranscript, setFallbackTranscript] = useState<string>('');

  // MediaRecorder & Live Web Audio Waveform state
  const [clips, setClips] = useState<Partial<Record<ClipSlotId, RecordedClip>>>({});
  const [activeSlot, setActiveSlot] = useState<ClipSlotId | null>(null);
  const [elapsedSec, setElapsedSec] = useState<number>(0);
  const [waveformBars, setWaveformBars] = useState<number[]>(() => Array(18).fill(8));
  const [recorderError, setRecorderError] = useState<string | null>(null);

  // Analysis state
  const [isAnalyzing, setIsAnalyzing] = useState<boolean>(false);
  const [analyzeError, setAnalyzeError] = useState<string | null>(null);
  const [analyzeNotice, setAnalyzeNotice] = useState<string | null>(null);

  // Profile editor inputs
  const [newPhraseInput, setNewPhraseInput] = useState<string>('');
  const [newBannedInput, setNewBannedInput] = useState<string>('');
  const [newRuleInput, setNewRuleInput] = useState<string>('');
  const [showCadenceSnippets, setShowCadenceSnippets] = useState<boolean>(false);

  // Instant "Voice Mirror" Preview state
  const [previewTopic, setPreviewTopic] = useState<string>('');
  const [isTestingVoice, setIsTestingVoice] = useState<boolean>(false);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [previewResult, setPreviewResult] = useState<VoiceDnaPreviewResult | null>(null);

  // Creator Memory (Creator Brain) state
  const activeCreatorMemory = sanitizeCreatorMemoryStore(
    creatorMemory || createEmptyCreatorMemoryStore()
  );
  const activeMemoryRuleCount = countCreatorMemoryRules(activeCreatorMemory);
  const activeMemoryWordCount = countCreatorMemoryWords(activeCreatorMemory);
  const [memoryCategoryInput, setMemoryCategoryInput] =
    useState<CreatorMemoryCategory>('provenPatterns');
  const [memoryTextInput, setMemoryTextInput] = useState<string>('');
  const [memoryPinInput, setMemoryPinInput] = useState<boolean>(false);
  const [isMergingMemory, setIsMergingMemory] = useState<boolean>(false);
  const [memoryFeedback, setMemoryFeedback] = useState<string | null>(null);
  const [editingRuleId, setEditingRuleId] = useState<string | null>(null);
  const [editingRuleText, setEditingRuleText] = useState<string>('');

  const handleAddCreatorMemoryRule = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const trimmed = memoryTextInput.trim();
    if (!trimmed) return;
    const signal = {
      category: memoryCategoryInput,
      text: trimmed,
      source: 'user' as const,
      pinned: memoryPinInput,
    };
    const existingAll = [
      ...activeCreatorMemory.provenPatterns,
      ...activeCreatorMemory.avoidList,
      ...activeCreatorMemory.activeContext,
    ];
    const replacedCount = existingAll.filter((existing) =>
      rulesAreConflicting(existing, { category: memoryCategoryInput, text: trimmed })
    ).length;

    const deterministicStore = mergeCreatorMemoryDeterministic({
      currentMemory: activeCreatorMemory,
      newSignals: [signal],
    });
    onUpdateCreatorMemory?.(deterministicStore);
    setMemoryTextInput('');
    setMemoryPinInput(false);
    if (replacedCount > 0) {
      setMemoryFeedback(
        `Replaced ${replacedCount} conflicting older rule${
          replacedCount > 1 ? 's' : ''
        } in Creator Brain.`
      );
    } else {
      setMemoryFeedback('Rule added to Creator Brain.');
    }

    setIsMergingMemory(true);
    try {
      const resp = await aiFetch('/api/creator-memory/merge', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          currentMemory: activeCreatorMemory,
          newSignals: [signal],
        }),
      });
      if (resp.ok) {
        const data = (await resp.json().catch(() => ({}))) as {
          creatorMemory?: CreatorMemoryStore;
        };
        if (data?.creatorMemory) {
          // Ensure deterministic conflict elimination is always respected
          const verified = mergeCreatorMemoryDeterministic({
            currentMemory: data.creatorMemory,
            newSignals: [signal],
          });
          onUpdateCreatorMemory?.(verified);
        }
      }
    } catch {
      // Deterministic local merge already applied cleanly
    } finally {
      setIsMergingMemory(false);
    }
  };

  const handleTogglePinMemoryRule = (category: CreatorMemoryCategory, ruleId: string) => {
    const updatedCategory = activeCreatorMemory[category].map((rule) =>
      rule.id === ruleId
        ? { ...rule, pinned: !rule.pinned, updatedAtIso: new Date().toISOString() }
        : rule
    );
    const nextStore = sanitizeCreatorMemoryStore({
      ...activeCreatorMemory,
      [category]: updatedCategory,
      updatedAtIso: new Date().toISOString(),
    });
    onUpdateCreatorMemory?.(nextStore);
    void aiFetch('/api/creator-memory', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ creatorMemory: nextStore }),
    }).catch(() => {});
  };

  const handleDeleteMemoryRule = (category: CreatorMemoryCategory, ruleId: string) => {
    const updatedCategory = activeCreatorMemory[category].filter((rule) => rule.id !== ruleId);
    const nextStore = sanitizeCreatorMemoryStore({
      ...activeCreatorMemory,
      [category]: updatedCategory,
      updatedAtIso: new Date().toISOString(),
    });
    onUpdateCreatorMemory?.(nextStore);
    setMemoryFeedback('Rule removed from Creator Brain.');
    void aiFetch('/api/creator-memory', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ creatorMemory: nextStore }),
    }).catch(() => {});
  };

  const handleSaveEditedMemoryRule = (category: CreatorMemoryCategory, rule: CreatorMemoryRule) => {
    const trimmed = editingRuleText.trim();
    if (!trimmed) {
      setEditingRuleId(null);
      return;
    }
    const withoutOld: CreatorMemoryStore = {
      ...activeCreatorMemory,
      [category]: activeCreatorMemory[category].filter((item) => item.id !== rule.id),
    };
    const merged = mergeCreatorMemoryDeterministic({
      currentMemory: withoutOld,
      newSignals: [
        {
          category,
          text: trimmed,
          source: 'user',
          pinned: rule.pinned,
        },
      ],
    });
    onUpdateCreatorMemory?.(merged);
    setEditingRuleId(null);
    setEditingRuleText('');
    setMemoryFeedback('Rule updated in Creator Brain.');
    void aiFetch('/api/creator-memory', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ creatorMemory: merged }),
    }).catch(() => {});
  };

  // Refs for cleanup
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const rafRef = useRef<number | null>(null);
  const timerRef = useRef<number | null>(null);
  const chunksRef = useRef<BlobPart[]>([]);
  const startedAtRef = useRef<number>(0);
  const fileUploadRef = useRef<HTMLInputElement | null>(null);
  const clipsRef = useRef(clips);
  clipsRef.current = clips;

  const stopAudioHardware = () => {
    if (timerRef.current !== null) {
      window.clearInterval(timerRef.current);
      timerRef.current = null;
    }
    if (rafRef.current !== null) {
      window.cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (audioCtxRef.current) {
      audioCtxRef.current.close().catch(() => {});
      audioCtxRef.current = null;
    }
    if (mediaStreamRef.current) {
      mediaStreamRef.current.getTracks().forEach((t) => t.stop());
      mediaStreamRef.current = null;
    }
    setWaveformBars(Array(18).fill(8));
  };

  useEffect(() => {
    return () => {
      try {
        if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
          mediaRecorderRef.current.stop();
        }
      } catch {
        // ignore
      }
      stopAudioHardware();
      Object.values(clipsRef.current).forEach((clip) => {
        if (clip?.url) URL.revokeObjectURL(clip.url);
      });
    };
  }, []);

  const currentStep1Prompt = VOICE_DNA_STEP1_PROMPTS[step1PromptIdx % VOICE_DNA_STEP1_PROMPTS.length];

  const handleShufflePrompt = () => {
    setStep1PromptIdx((prev) => (prev + 1) % VOICE_DNA_STEP1_PROMPTS.length);
  };

  const getSlotMeta = (slot: ClipSlotId): { stepLabel: string; promptText: string } => {
    if (slot === 'step1') {
      return { stepLabel: 'Step 1 — Everyday Voice Note', promptText: currentStep1Prompt };
    }
    const found = VOICE_DNA_BONUS_PROMPTS.find((p) => p.id === slot);
    return {
      stepLabel: found ? `${found.label} (${found.toneTag})` : 'Bonus Sample',
      promptText: found?.prompt || 'Casual spoken sample',
    };
  };

  const handleStartRecording = async (slot: ClipSlotId) => {
    setRecorderError(null);
    setAnalyzeError(null);

    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      setRecorderError(
        'Microphone recording is not supported in this browser. Use the voice memo upload or paste spoken text option below.'
      );
      setShowFallbackPanel(true);
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      mediaStreamRef.current = stream;

      const preferredMime = pickSupportedRecorderMime();
      const recorder = preferredMime
        ? new MediaRecorder(stream, { mimeType: preferredMime })
        : new MediaRecorder(stream);
      mediaRecorderRef.current = recorder;
      chunksRef.current = [];
      startedAtRef.current = Date.now();
      setActiveSlot(slot);
      setElapsedSec(0);

      // Live Web Audio API waveform meter
      try {
        const AudioCtxCtor =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
        if (AudioCtxCtor) {
          const ctx = new AudioCtxCtor();
          audioCtxRef.current = ctx;
          const source = ctx.createMediaStreamSource(stream);
          const analyser = ctx.createAnalyser();
          analyser.fftSize = 64;
          source.connect(analyser);
          const data = new Uint8Array(analyser.frequencyBinCount);
          const tick = () => {
            analyser.getByteFrequencyData(data);
            const bars: number[] = [];
            for (let i = 0; i < 18; i++) {
              const sample = data[i % data.length] || 0;
              bars.push(Math.max(8, Math.min(100, Math.round((sample / 255) * 100))));
            }
            setWaveformBars(bars);
            rafRef.current = window.requestAnimationFrame(tick);
          };
          rafRef.current = window.requestAnimationFrame(tick);
        }
      } catch {
        // Waveform visual is optional enhancement
      }

      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) {
          chunksRef.current.push(ev.data);
        }
      };

      recorder.onstop = () => {
        const durationSec = Math.max(1, Math.round((Date.now() - startedAtRef.current) / 1000));
        const finalMime = recorder.mimeType || preferredMime || 'audio/webm';
        const blob = new Blob(chunksRef.current, { type: finalMime });
        const url = URL.createObjectURL(blob);
        const meta = getSlotMeta(slot);

        setClips((prev) => {
          const existing = prev[slot];
          if (existing?.url) URL.revokeObjectURL(existing.url);
          return {
            ...prev,
            [slot]: {
              blob,
              url,
              mimeType: finalMime,
              durationSec,
              promptText: meta.promptText,
              stepLabel: meta.stepLabel,
            },
          };
        });
        setActiveSlot(null);
        stopAudioHardware();
      };

      recorder.start(250);
      timerRef.current = window.setInterval(() => {
        setElapsedSec(Math.floor((Date.now() - startedAtRef.current) / 1000));
      }, 250);
    } catch (err) {
      stopAudioHardware();
      setActiveSlot(null);
      const msg =
        err instanceof Error && /denied|permission/i.test(err.message)
          ? 'Microphone access was blocked. Allow microphone permission or use the upload / paste spoken text fallback below.'
          : 'Could not access microphone. You can upload a short voice memo or paste natural spoken text below.';
      setRecorderError(msg);
      setShowFallbackPanel(true);
    }
  };

  const handleStopRecording = () => {
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      mediaRecorderRef.current.stop();
    } else {
      setActiveSlot(null);
      stopAudioHardware();
    }
  };

  const handleClearClip = (slot: ClipSlotId) => {
    setClips((prev) => {
      const next = { ...prev };
      if (next[slot]?.url) URL.revokeObjectURL(next[slot]!.url);
      delete next[slot];
      return next;
    });
  };

  const handleUploadAudioMemo = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (file.size > 16 * 1024 * 1024) {
      setRecorderError('Please upload a short voice memo under 16 MB (30–90 seconds is ideal).');
      return;
    }
    setRecorderError(null);
    const url = URL.createObjectURL(file);
    const meta = getSlotMeta('step1');
    setClips((prev) => {
      if (prev.step1?.url) URL.revokeObjectURL(prev.step1.url);
      return {
        ...prev,
        step1: {
          blob: file,
          url,
          mimeType: file.type || 'audio/mp4',
          durationSec: 45,
          promptText: meta.promptText,
          stepLabel: `Uploaded Voice Memo (${file.name})`,
          fileName: file.name,
        },
      };
    });
  };

  const recordedList = (['step1', 'opinion', 'teaching'] as ClipSlotId[])
    .map((slot) => clips[slot])
    .filter((c): c is RecordedClip => Boolean(c));

  const canAnalyze = recordedList.length > 0 || fallbackTranscript.trim().length >= 25;

  const handleAnalyzeVoiceDna = async () => {
    if (!canAnalyze || isAnalyzing) return;
    setAnalyzeError(null);
    setAnalyzeNotice(null);
    setIsAnalyzing(true);
    try {
      const encodedRecordings = await Promise.all(
        recordedList.map(async (clip) => ({
          audioBase64: await blobToBase64(clip.blob),
          mimeType: clip.mimeType,
          promptText: clip.promptText,
          stepLabel: clip.stepLabel,
          durationSec: clip.durationSec,
          fileName: clip.fileName,
        }))
      );

      const res = await aiFetch('/api/voice-dna/analyze', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          recordings: encodedRecordings,
          fallbackTranscript: fallbackTranscript.trim() || undefined,
          profileId: getActiveRoutingProfileId() || undefined,
        }),
      });
      const data = (await res.json()) as {
        voiceDna?: VoiceDnaProfile;
        fallbackUsed?: boolean;
        error?: string;
      };
      if (!res.ok || !data.voiceDna) {
        throw new Error(data.error || 'Could not analyze Voice DNA right now.');
      }

      onUpdateVoiceDna(data.voiceDna);
      setIsRecordingFlowOpen(false);
      setPreviewResult(null);
      setAnalyzeNotice(
        data.fallbackUsed
          ? 'Voice DNA extracted from your spoken text sample and activated globally.'
          : 'Voice DNA extracted directly from your voice sample and activated globally.'
      );
    } catch (err) {
      setAnalyzeError(err instanceof Error ? err.message : 'Voice DNA analysis failed.');
    } finally {
      setIsAnalyzing(false);
    }
  };

  const updateProfileField = (patch: Partial<VoiceDnaProfile>) => {
    if (!voiceDna) return;
    const next: VoiceDnaProfile = {
      ...voiceDna,
      ...patch,
      measuredWpm:
        patch.measuredWpm !== undefined
          ? clampVoiceDnaWpm(patch.measuredWpm)
          : voiceDna.measuredWpm,
      wordsToAvoid:
        patch.wordsToAvoid !== undefined
          ? mergePermanentBanList(patch.wordsToAvoid)
          : voiceDna.wordsToAvoid,
      updatedAt: new Date().toISOString(),
    };
    onUpdateVoiceDna(next);
  };

  const handleAddPhrase = () => {
    if (!voiceDna) return;
    const val = newPhraseInput.trim();
    if (!val) return;
    if (voiceDna.signaturePhrases.some((p) => p.toLowerCase() === val.toLowerCase())) {
      setNewPhraseInput('');
      return;
    }
    updateProfileField({ signaturePhrases: [...voiceDna.signaturePhrases, val].slice(0, 14) });
    setNewPhraseInput('');
  };

  const handleAddBannedWord = () => {
    if (!voiceDna) return;
    const val = newBannedInput.trim();
    if (!val) return;
    updateProfileField({ wordsToAvoid: [...voiceDna.wordsToAvoid, val] });
    setNewBannedInput('');
  };

  const handleAddRule = () => {
    if (!voiceDna) return;
    const val = newRuleInput.trim();
    if (!val) return;
    updateProfileField({ summaryRules: [...voiceDna.summaryRules, val].slice(0, 14) });
    setNewRuleInput('');
  };

  const handleRunVoicePreview = async () => {
    if (!voiceDna || isTestingVoice) return;
    setPreviewError(null);
    setIsTestingVoice(true);
    try {
      const res = await aiFetch('/api/voice-dna/preview', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          voiceDna,
          topic: previewTopic.trim() || undefined,
          niche: creatorNiche || undefined,
          profileId: getActiveRoutingProfileId() || undefined,
        }),
      });
      const data = (await res.json()) as { preview?: VoiceDnaPreviewResult; error?: string };
      if (!res.ok || !data.preview) {
        throw new Error(data.error || 'Could not generate a Voice Mirror preview.');
      }
      setPreviewResult(data.preview);
    } catch (err) {
      setPreviewError(err instanceof Error ? err.message : 'Preview generation failed.');
    } finally {
      setIsTestingVoice(false);
    }
  };

  return (
    <div className="space-y-4" data-testid="voice-dna-settings-panel">
      {/* Top Status Banner when profile exists */}
      {voiceDna && (
        <div className="bg-[#090F13] border border-[#1E313B] rounded-lg p-4 flex flex-wrap items-center justify-between gap-3">
          <div className="space-y-0.5">
            <div className="flex items-center gap-2">
              <Volume2 className="w-4 h-4 text-[#F28C28]" aria-hidden="true" />
              <span className="text-sm font-semibold text-[#F1F5F6]">
                Voice DNA {voiceDna.enabled ? 'Active Globally' : 'Paused'}
              </span>
              <span className="text-[11px] font-mono tabular-nums px-2 py-0.5 rounded bg-[#111B21] border border-[#24353F] text-[#2BB3C0]">
                {voiceDna.measuredWpm} WPM
              </span>
            </div>
            <p className="text-xs text-[#8CA0AB]">
              Applied automatically to YouTuMax AI Agent, Instagram Stories, Scripts, Hooks, Brainstorms, and Carousels.
            </p>
          </div>

          <div className="flex items-center gap-2.5">
            <label className="inline-flex items-center gap-2 text-xs text-[#C6D4DB] cursor-pointer select-none">
              <span>Apply Voice DNA globally</span>
              <button
                type="button"
                role="switch"
                aria-checked={voiceDna.enabled}
                aria-label="Apply Voice DNA globally"
                data-testid="voice-dna-global-toggle"
                onClick={() => updateProfileField({ enabled: !voiceDna.enabled })}
                className={`relative inline-flex h-5 w-9 items-center rounded-full transition-colors cursor-pointer ${
                  voiceDna.enabled ? 'bg-[#F28C28]' : 'bg-[#24353F]'
                }`}
              >
                <span
                  className={`inline-block h-3.5 w-3.5 rounded-full bg-[#070B0E] transition-transform ${
                    voiceDna.enabled ? 'translate-x-4.5' : 'translate-x-1'
                  }`}
                />
              </button>
            </label>
            <button
              type="button"
              data-testid="voice-dna-rerecord-btn"
              onClick={() => setIsRecordingFlowOpen((prev) => !prev)}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-[#C6D4DB] hover:text-[#F1F5F6] bg-[#111B21] border border-[#24353F] hover:border-[#F28C28] rounded-md cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
              {isRecordingFlowOpen ? 'Back to Profile' : 'Re-record Test'}
            </button>
          </div>
        </div>
      )}

      {analyzeNotice && (
        <div
          role="status"
          className="flex items-center gap-2 px-3.5 py-2.5 rounded-lg bg-[#0D221B] border border-[#1F5C47] text-xs text-[#6EE7B7]"
        >
          <Check className="w-4 h-4 shrink-0" aria-hidden="true" />
          <span>{analyzeNotice}</span>
        </div>
      )}

      {/* =====================================================================
          SPEAKING TEST RECORDER FLOW
      ===================================================================== */}
      {isRecordingFlowOpen && (
        <div className="space-y-4" data-testid="voice-dna-recorder-flow">
          {/* Mandatory Pre-Recording Guidance */}
          <div className="bg-[#121A20] border border-[#F28C28]/40 rounded-lg p-4 space-y-1.5">
            <div className="flex items-center gap-2 text-xs font-semibold text-[#F28C28]">
              <Mic className="w-4 h-4" aria-hidden="true" />
              <span>Speaking Test — Style Only (Zero Topic Leakage)</span>
            </div>
            <p className="text-xs text-[#E2EBEF] leading-relaxed font-medium">
              Topic does not matter. Talk like you&apos;re sending a voice note to a friend. We ignore what you did—we only study how you talk.
            </p>
          </div>

          {recorderError && (
            <div className="flex items-start gap-2 px-3.5 py-2.5 rounded-lg bg-[#2A1414] border border-[#6E2A2A] text-xs text-[#FCA5A5]">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
              <span>{recorderError}</span>
            </div>
          )}

          {/* STEP 1: Required 30–60s Everyday Prompt */}
          <section className="bg-[#090F13] border border-[#1E313B] rounded-lg p-4 space-y-3.5">
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="flex items-center gap-2">
                  <span className="text-[10px] font-mono uppercase tracking-wider px-2 py-0.5 rounded bg-[#F28C28]/15 text-[#F28C28] border border-[#F28C28]/35">
                    Step 1 · Required · 30–60s
                  </span>
                  {clips.step1 && (
                    <span className="text-[11px] font-mono text-[#34D399]">
                      Recorded · {formatTimer(clips.step1.durationSec)}
                    </span>
                  )}
                </div>
                <p
                  data-testid="voice-dna-step1-prompt"
                  className="text-base font-semibold text-[#F1F5F6] mt-2"
                >
                  &ldquo;{currentStep1Prompt}&rdquo;
                </p>
              </div>
              <button
                type="button"
                data-testid="voice-dna-shuffle-prompt-btn"
                disabled={activeSlot !== null}
                onClick={handleShufflePrompt}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-[#C6D4DB] hover:text-[#F1F5F6] bg-[#111B21] border border-[#24353F] hover:border-[#2BB3C0] rounded-md cursor-pointer disabled:opacity-50 shrink-0"
              >
                <Shuffle className="w-3.5 h-3.5" aria-hidden="true" />
                Shuffle prompt
              </button>
            </div>

            {/* Live Waveform + Timer when recording Step 1 */}
            {activeSlot === 'step1' && (
              <div
                data-testid="voice-dna-live-waveform"
                className="bg-[#0D1418] border border-[#F28C28]/50 rounded-md p-3 flex items-center justify-between gap-4"
              >
                <div className="flex items-center gap-2">
                  <span className="w-2.5 h-2.5 rounded-full bg-[#EF4444] animate-pulse" />
                  <span className="text-xs font-mono tabular-nums text-[#F1F5F6]">
                    {formatTimer(elapsedSec)}
                  </span>
                  <span className="text-[11px] text-[#8CA0AB]">Aim for 30–60s</span>
                </div>
                <div className="flex items-center gap-1 h-7 flex-1 justify-end" aria-hidden="true">
                  {waveformBars.map((level, idx) => (
                    <span
                      key={idx}
                      className="w-1 rounded-full bg-[#F28C28] transition-all duration-75"
                      style={{ height: `${Math.max(15, level)}%` }}
                    />
                  ))}
                </div>
              </div>
            )}

            {/* Controls for Step 1 */}
            <div className="flex flex-wrap items-center gap-2.5">
              {activeSlot === 'step1' ? (
                <button
                  type="button"
                  data-testid="voice-dna-stop-step1-btn"
                  onClick={handleStopRecording}
                  className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-[#DC2626] hover:bg-[#EF4444] rounded-md cursor-pointer"
                >
                  <Square className="w-3.5 h-3.5 fill-current" aria-hidden="true" />
                  Stop Recording
                </button>
              ) : (
                <button
                  type="button"
                  data-testid="voice-dna-start-step1-btn"
                  disabled={activeSlot !== null}
                  onClick={() => void handleStartRecording('step1')}
                  className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-[#070B0E] bg-[#F28C28] hover:bg-[#FF9E3D] rounded-md cursor-pointer disabled:opacity-50"
                >
                  <Mic className="w-3.5 h-3.5" aria-hidden="true" />
                  {clips.step1 ? 'Re-record Step 1' : 'Start Speaking Test'}
                </button>
              )}

              {clips.step1 && activeSlot !== 'step1' && (
                <>
                  <audio controls preload="metadata" src={clips.step1.url} className="h-8 max-w-[220px]" />
                  <button
                    type="button"
                    aria-label="Remove Step 1 recording"
                    onClick={() => handleClearClip('step1')}
                    className="p-1.5 text-[#8CA0AB] hover:text-[#FCA5A5] rounded-md cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                </>
              )}
            </div>
          </section>

          {/* OPTIONAL BONUS PROMPTS (Skippable) */}
          <section className="bg-[#090F13] border border-[#1A2830] rounded-lg overflow-hidden">
            <button
              type="button"
              data-testid="voice-dna-bonus-toggle"
              aria-expanded={showBonusPrompts}
              onClick={() => setShowBonusPrompts((v) => !v)}
              className="w-full px-4 py-3 flex items-center justify-between text-left hover:bg-[#0D1418] cursor-pointer"
            >
              <div>
                <span className="text-xs font-semibold text-[#E2EBEF]">
                  Optional Bonus Prompts (Higher Accuracy — Skippable)
                </span>
                <p className="text-[11px] text-[#7D939E] mt-0.5">
                  Add ~30s opinion/hook tone or teaching tone clips so YouTuMax nails your hook delivery too.
                </p>
              </div>
              {showBonusPrompts ? (
                <ChevronUp className="w-4 h-4 text-[#8CA0AB]" aria-hidden="true" />
              ) : (
                <ChevronDown className="w-4 h-4 text-[#8CA0AB]" aria-hidden="true" />
              )}
            </button>

            {showBonusPrompts && (
              <div className="px-4 pb-4 pt-1 space-y-3 border-t border-[#1A2830]">
                {VOICE_DNA_BONUS_PROMPTS.map((bonus) => {
                  const slotClip = clips[bonus.id];
                  const isRec = activeSlot === bonus.id;
                  return (
                    <div
                      key={bonus.id}
                      className="p-3 rounded-md bg-[#0D1418] border border-[#1E313B] space-y-2.5"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-[10px] font-mono uppercase tracking-wider text-[#2BB3C0]">
                          {bonus.label} · {bonus.toneTag} ({bonus.targetSeconds})
                        </span>
                        {slotClip && (
                          <span className="text-[11px] font-mono text-[#34D399]">
                            Recorded · {formatTimer(slotClip.durationSec)}
                          </span>
                        )}
                      </div>
                      <p className="text-xs font-medium text-[#F1F5F6]">&ldquo;{bonus.prompt}&rdquo;</p>

                      {isRec && (
                        <div className="flex items-center justify-between gap-3 bg-[#090F13] border border-[#2BB3C0]/40 rounded px-2.5 py-2">
                          <div className="flex items-center gap-2">
                            <span className="w-2 h-2 rounded-full bg-[#EF4444] animate-pulse" />
                            <span className="text-xs font-mono tabular-nums text-[#F1F5F6]">
                              {formatTimer(elapsedSec)}
                            </span>
                          </div>
                          <div className="flex items-center gap-0.5 h-5" aria-hidden="true">
                            {waveformBars.slice(0, 12).map((level, idx) => (
                              <span
                                key={idx}
                                className="w-1 rounded-full bg-[#2BB3C0]"
                                style={{ height: `${Math.max(15, level)}%` }}
                              />
                            ))}
                          </div>
                        </div>
                      )}

                      <div className="flex flex-wrap items-center gap-2">
                        {isRec ? (
                          <button
                            type="button"
                            onClick={handleStopRecording}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-[#DC2626] hover:bg-[#EF4444] rounded-md cursor-pointer"
                          >
                            <Square className="w-3 h-3 fill-current" aria-hidden="true" />
                            Stop
                          </button>
                        ) : (
                          <button
                            type="button"
                            disabled={activeSlot !== null}
                            onClick={() => void handleStartRecording(bonus.id)}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#F1F5F6] bg-[#111B21] border border-[#24353F] hover:border-[#2BB3C0] rounded-md cursor-pointer disabled:opacity-50"
                          >
                            <Mic className="w-3 h-3 text-[#2BB3C0]" aria-hidden="true" />
                            {slotClip ? 'Re-record' : 'Record ~30s'}
                          </button>
                        )}
                        {slotClip && !isRec && (
                          <>
                            <audio controls preload="metadata" src={slotClip.url} className="h-7 max-w-[200px]" />
                            <button
                              type="button"
                              aria-label={`Remove ${bonus.label} recording`}
                              onClick={() => handleClearClip(bonus.id)}
                              className="p-1 text-[#8CA0AB] hover:text-[#FCA5A5] cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                            </button>
                          </>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          {/* NO-MIC FALLBACK: Upload Voice Memo OR Paste Unedited Spoken Text */}
          <section className="bg-[#090F13] border border-[#1A2830] rounded-lg overflow-hidden">
            <button
              type="button"
              data-testid="voice-dna-fallback-toggle"
              aria-expanded={showFallbackPanel}
              onClick={() => setShowFallbackPanel((v) => !v)}
              className="w-full px-4 py-3 flex items-center justify-between text-left hover:bg-[#0D1418] cursor-pointer"
            >
              <div className="flex items-center gap-2">
                <FileAudio className="w-4 h-4 text-[#8CA0AB]" aria-hidden="true" />
                <span className="text-xs font-medium text-[#C6D4DB]">
                  No microphone? Upload a voice memo or paste raw spoken text
                </span>
              </div>
              {showFallbackPanel ? (
                <ChevronUp className="w-4 h-4 text-[#8CA0AB]" aria-hidden="true" />
              ) : (
                <ChevronDown className="w-4 h-4 text-[#8CA0AB]" aria-hidden="true" />
              )}
            </button>

            {showFallbackPanel && (
              <div className="px-4 pb-4 pt-2 space-y-3 border-t border-[#1A2830]">
                <div className="flex flex-wrap items-center gap-2.5">
                  <input
                    ref={fileUploadRef}
                    type="file"
                    accept="audio/*,.mp3,.m4a,.wav,.webm,.ogg"
                    onChange={handleUploadAudioMemo}
                    className="hidden"
                  />
                  <button
                    type="button"
                    data-testid="voice-dna-upload-audio-btn"
                    onClick={() => fileUploadRef.current?.click()}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#F1F5F6] bg-[#111B21] border border-[#24353F] hover:border-[#F28C28] rounded-md cursor-pointer"
                  >
                    <Upload className="w-3.5 h-3.5 text-[#F28C28]" aria-hidden="true" />
                    Upload Voice Memo (.mp3 / .m4a / .wav)
                  </button>
                  <span className="text-[11px] text-[#7D939E]">
                    Or type/paste raw unedited speech below:
                  </span>
                </div>

                <div>
                  <label htmlFor="voice-dna-fallback-textarea" className="sr-only">
                    Paste raw unedited spoken text
                  </label>
                  <textarea
                    id="voice-dna-fallback-textarea"
                    data-testid="voice-dna-fallback-textarea"
                    rows={4}
                    value={fallbackTranscript}
                    onChange={(e) => setFallbackTranscript(e.target.value)}
                    placeholder="Type or dictate 3–5 unedited sentences exactly how you naturally talk to a friend (e.g., answering what you did today—we ignore the topic and study only your phrasing and rhythm)..."
                    className="w-full px-3 py-2 text-xs bg-[#0D1418] border border-[#24353F] focus:border-[#F28C28] rounded-md text-[#F1F5F6] placeholder-[#526873] outline-none resize-y"
                  />
                </div>
              </div>
            )}
          </section>

          {analyzeError && (
            <div className="flex items-start gap-2 px-3.5 py-2.5 rounded-lg bg-[#2A1414] border border-[#6E2A2A] text-xs text-[#FCA5A5]">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
              <span>{analyzeError}</span>
            </div>
          )}

          {/* Analyze CTA */}
          <div className="flex items-center justify-between gap-3 pt-1">
            <span className="text-[11px] text-[#7D939E]">
              {recordedList.length > 0
                ? `${recordedList.length} audio clip${recordedList.length > 1 ? 's' : ''} ready for multimodal voice analysis`
                : fallbackTranscript.trim().length >= 25
                  ? 'Raw spoken text sample ready for Voice DNA analysis'
                  : 'Record Step 1 (or use fallback above) to unlock analysis'}
            </span>
            <button
              type="button"
              data-testid="voice-dna-analyze-btn"
              disabled={!canAnalyze || isAnalyzing || activeSlot !== null}
              onClick={() => void handleAnalyzeVoiceDna()}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-[#070B0E] bg-[#F28C28] hover:bg-[#FF9E3D] rounded-md transition-colors cursor-pointer disabled:opacity-50"
            >
              {isAnalyzing ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
              ) : (
                <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
              )}
              {isAnalyzing ? 'Analyzing How You Speak...' : 'Analyze My Voice DNA'}
            </button>
          </div>
        </div>
      )}

      {/* =====================================================================
          EDITABLE VOICE DNA PROFILE + INSTANT "VOICE MIRROR" PREVIEW
      ===================================================================== */}
      {voiceDna && !isRecordingFlowOpen && (
        <div className="space-y-4" data-testid="voice-dna-profile-card">
          {/* Measured WPM + Pacing + Tone */}
          <section className="bg-[#090F13] border border-[#1A2830] rounded-lg p-4 space-y-3.5">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="bg-[#0D1418] border border-[#1E313B] rounded-md p-3">
                <label
                  htmlFor="voice-dna-wpm-input"
                  className="block text-[10px] font-mono uppercase tracking-wider text-[#8CA0AB]"
                >
                  {voiceDna.wpmSource === 'estimated'
                    ? 'Target Speed (WPM)'
                    : 'Measured Speed (WPM)'}
                </label>
                <div className="flex items-center gap-2 mt-1.5">
                  <input
                    id="voice-dna-wpm-input"
                    data-testid="voice-dna-wpm-input"
                    type="number"
                    min={VOICE_DNA_MIN_WPM}
                    max={VOICE_DNA_MAX_WPM}
                    value={voiceDna.measuredWpm}
                    onChange={(e) =>
                      updateProfileField({
                        measuredWpm: Number(e.target.value),
                        wpmSource: 'manual',
                      })
                    }
                    className="w-20 px-2 py-1 text-sm font-mono font-bold text-[#F28C28] bg-[#090F13] border border-[#24353F] rounded outline-none"
                  />
                  <span className="text-[11px] font-mono text-[#7D939E]">
                    ({(voiceDna.measuredWpm / 60).toFixed(2)} w/s)
                  </span>
                </div>
                {voiceDna.wpmSource === 'estimated' && (
                  <p className="mt-1.5 text-[10px] leading-snug text-[#8CA0AB]">
                    Pace not measured (record audio for exact WPM)
                  </p>
                )}
              </div>

              <div className="sm:col-span-2 bg-[#0D1418] border border-[#1E313B] rounded-md p-3">
                <label
                  htmlFor="voice-dna-tone-input"
                  className="block text-[10px] font-mono uppercase tracking-wider text-[#8CA0AB]"
                >
                  Tone &amp; Energy
                </label>
                <input
                  id="voice-dna-tone-input"
                  type="text"
                  value={voiceDna.toneAndEnergy}
                  onChange={(e) => updateProfileField({ toneAndEnergy: e.target.value })}
                  className="w-full mt-1.5 px-2.5 py-1 text-xs text-[#F1F5F6] bg-[#090F13] border border-[#24353F] focus:border-[#2BB3C0] rounded outline-none"
                />
              </div>
            </div>

            <div>
              <label
                htmlFor="voice-dna-rhythm-textarea"
                className="block text-[10px] font-mono uppercase tracking-wider text-[#8CA0AB] mb-1"
              >
                Rhythm &amp; Pacing
              </label>
              <textarea
                id="voice-dna-rhythm-textarea"
                rows={2}
                value={voiceDna.pacingAndRhythm}
                onChange={(e) => updateProfileField({ pacingAndRhythm: e.target.value })}
                className="w-full px-3 py-2 text-xs text-[#E2EBEF] bg-[#0D1418] border border-[#24353F] focus:border-[#2BB3C0] rounded-md outline-none resize-none"
              />
            </div>
          </section>

          {/* Words You Use & Words We Ban */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {/* Words You Use */}
            <section className="bg-[#090F13] border border-[#1A2830] rounded-lg p-4 space-y-2.5">
              <h3 className="text-xs font-semibold text-[#F1F5F6]">Words &amp; Connectors You Use</h3>
              <div className="flex flex-wrap gap-1.5">
                {voiceDna.signaturePhrases.map((phrase, idx) => (
                  <span
                    key={`${phrase}-${idx}`}
                    className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] rounded bg-[#11242B] border border-[#2BB3C0]/35 text-[#8DE0E8]"
                  >
                    <span>{phrase}</span>
                    <button
                      type="button"
                      aria-label={`Remove phrase ${phrase}`}
                      onClick={() =>
                        updateProfileField({
                          signaturePhrases: voiceDna.signaturePhrases.filter((_, i) => i !== idx),
                        })
                      }
                      className="text-[#8CA0AB] hover:text-white cursor-pointer"
                    >
                      <X className="w-3 h-3" aria-hidden="true" />
                    </button>
                  </span>
                ))}
                {voiceDna.signaturePhrases.length === 0 && (
                  <span className="text-[11px] text-[#6D828D]">None added yet.</span>
                )}
              </div>
              <div className="flex items-center gap-1.5 pt-1">
                <input
                  type="text"
                  value={newPhraseInput}
                  onChange={(e) => setNewPhraseInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      handleAddPhrase();
                    }
                  }}
                  placeholder="Add natural connector..."
                  aria-label="Add natural word or connector"
                  className="flex-1 px-2.5 py-1.5 text-xs bg-[#0D1418] border border-[#24353F] rounded text-[#F1F5F6] placeholder-[#526873] outline-none"
                />
                <button
                  type="button"
                  onClick={handleAddPhrase}
                  aria-label="Add phrase"
                  className="px-2.5 py-1.5 text-xs font-medium text-[#F1F5F6] bg-[#111B21] border border-[#24353F] hover:border-[#2BB3C0] rounded cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              </div>
            </section>

            {/* Words We Ban */}
            <section className="bg-[#090F13] border border-[#1A2830] rounded-lg p-4 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-xs font-semibold text-[#F1F5F6]">Words We Ban</h3>
                <span className="text-[10px] font-mono text-[#7D939E]">Anti-AI-slop locked</span>
              </div>
              <div className="flex flex-wrap gap-1.5 max-h-28 overflow-y-auto pr-1">
                {voiceDna.wordsToAvoid.map((word, idx) => {
                  const isPermanent = PERMANENT_BAN_SET.has(word.toLowerCase());
                  return (
                    <span
                      key={`${word}-${idx}`}
                      className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] rounded bg-[#221316] border border-[#6E2A2A]/60 text-[#FCA5A5]"
                    >
                      <span>{word}</span>
                      {!isPermanent && (
                        <button
                          type="button"
                          aria-label={`Remove banned word ${word}`}
                          onClick={() =>
                            updateProfileField({
                              wordsToAvoid: voiceDna.wordsToAvoid.filter((_, i) => i !== idx),
                            })
                          }
                          className="text-[#FCA5A5]/70 hover:text-white cursor-pointer"
                        >
                          <X className="w-3 h-3" aria-hidden="true" />
                        </button>
                      )}
                    </span>
                  );
                })}
              </div>
              <div className="flex items-center gap-1.5 pt-1">
                <input
                  type="text"
                  value={newBannedInput}
                  onChange={(e) => setNewBannedInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      handleAddBannedWord();
                    }
                  }}
                  placeholder="Ban a word or cliché..."
                  aria-label="Add banned word"
                  className="flex-1 px-2.5 py-1.5 text-xs bg-[#0D1418] border border-[#24353F] rounded text-[#F1F5F6] placeholder-[#526873] outline-none"
                />
                <button
                  type="button"
                  onClick={handleAddBannedWord}
                  aria-label="Add banned word button"
                  className="px-2.5 py-1.5 text-xs font-medium text-[#F1F5F6] bg-[#111B21] border border-[#24353F] hover:border-[#F28C28] rounded cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              </div>
            </section>
          </div>

          {/* Writing Rules (Editable + Add Custom Rule) */}
          <section className="bg-[#090F13] border border-[#1A2830] rounded-lg p-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-xs font-semibold text-[#F1F5F6]">Your Writing &amp; Speaking Rules</h3>
              <span className="text-[11px] text-[#7D939E]">Edit, delete, or add rules anytime</span>
            </div>

            <ul className="space-y-2" data-testid="voice-dna-rules-list">
              {voiceDna.summaryRules.map((rule, idx) => (
                <li key={idx} className="flex items-center gap-2">
                  <input
                    type="text"
                    aria-label={`Writing rule ${idx + 1}`}
                    value={rule}
                    onChange={(e) => {
                      const nextRules = [...voiceDna.summaryRules];
                      nextRules[idx] = e.target.value;
                      updateProfileField({ summaryRules: nextRules });
                    }}
                    className="flex-1 px-2.5 py-1.5 text-xs text-[#E2EBEF] bg-[#0D1418] border border-[#1E313B] focus:border-[#F28C28] rounded outline-none"
                  />
                  <button
                    type="button"
                    aria-label={`Delete rule ${idx + 1}`}
                    onClick={() =>
                      updateProfileField({
                        summaryRules: voiceDna.summaryRules.filter((_, i) => i !== idx),
                      })
                    }
                    className="p-1.5 text-[#7D939E] hover:text-[#FCA5A5] rounded cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                </li>
              ))}
            </ul>

            <div className="flex items-center gap-2 pt-1">
              <input
                type="text"
                data-testid="voice-dna-add-rule-input"
                value={newRuleInput}
                onChange={(e) => setNewRuleInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    handleAddRule();
                  }
                }}
                placeholder='Add custom rule (e.g. "Never use emojis" or "Keep it blunt and dry")...'
                aria-label="Add custom writing rule"
                className="flex-1 px-3 py-1.5 text-xs bg-[#0D1418] border border-[#24353F] focus:border-[#F28C28] rounded-md text-[#F1F5F6] placeholder-[#526873] outline-none"
              />
              <button
                type="button"
                data-testid="voice-dna-add-rule-btn"
                onClick={handleAddRule}
                className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-[#070B0E] bg-[#F28C28] hover:bg-[#FF9E3D] rounded-md cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                Add Rule
              </button>
            </div>
          </section>

          {/* Collapsible Cadence Snippets (strictly labeled style-only) */}
          {voiceDna.cadenceSnippets.length > 0 && (
            <section className="bg-[#090F13] border border-[#1A2830] rounded-lg overflow-hidden">
              <button
                type="button"
                aria-expanded={showCadenceSnippets}
                onClick={() => setShowCadenceSnippets((v) => !v)}
                className="w-full px-4 py-2.5 flex items-center justify-between text-left hover:bg-[#0D1418] cursor-pointer"
              >
                <div className="flex items-center gap-2">
                  <span className="text-xs font-medium text-[#C6D4DB]">
                    Captured Cadence Snippets ({voiceDna.cadenceSnippets.length})
                  </span>
                  <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-[#111B21] text-[#2BB3C0] border border-[#24353F]">
                    Mimic rhythm only · topic ignored
                  </span>
                </div>
                {showCadenceSnippets ? (
                  <ChevronUp className="w-4 h-4 text-[#8CA0AB]" aria-hidden="true" />
                ) : (
                  <ChevronDown className="w-4 h-4 text-[#8CA0AB]" aria-hidden="true" />
                )}
              </button>
              {showCadenceSnippets && (
                <ul className="px-4 pb-3 pt-1 space-y-1.5 border-t border-[#1A2830]">
                  {voiceDna.cadenceSnippets.map((snip, idx) => (
                    <li
                      key={idx}
                      className="text-xs italic text-[#9EB1BC] bg-[#0D1418] border border-[#1A2830] rounded px-3 py-1.5"
                    >
                      &ldquo;{snip}&rdquo;
                    </li>
                  ))}
                </ul>
              )}
            </section>
          )}

          {/* INSTANT "VOICE MIRROR" VERIFICATION BOX */}
          <section
            data-testid="voice-dna-mirror-box"
            className="bg-[#090F13] border border-[#2BB3C0]/40 rounded-lg p-4 space-y-3"
          >
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <div className="flex items-center gap-2">
                  <Sparkles className="w-4 h-4 text-[#2BB3C0]" aria-hidden="true" />
                  <h3 className="text-sm font-semibold text-[#F1F5F6]">
                    Voice Mirror — Test My Voice
                  </h3>
                </div>
                <p className="text-xs text-[#8CA0AB] mt-0.5">
                  Generate a sample raw Instagram Story sequence and a YouTuMax AI Agent reply to verify it actually sounds like you.
                </p>
              </div>
            </div>

            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
              <input
                type="text"
                data-testid="voice-dna-preview-topic-input"
                value={previewTopic}
                onChange={(e) => setPreviewTopic(e.target.value)}
                placeholder="Optional topic (e.g., why I scrapped a video halfway through)..."
                aria-label="Optional test topic for Voice Mirror"
                className="flex-1 px-3 py-2 text-xs bg-[#0D1418] border border-[#24353F] focus:border-[#2BB3C0] rounded-md text-[#F1F5F6] placeholder-[#526873] outline-none"
              />
              <button
                type="button"
                data-testid="voice-dna-test-my-voice-btn"
                disabled={isTestingVoice}
                onClick={() => void handleRunVoicePreview()}
                className="inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-semibold text-[#070B0E] bg-[#2BB3C0] hover:bg-[#49C8D4] rounded-md transition-colors cursor-pointer disabled:opacity-50 shrink-0"
              >
                {isTestingVoice ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
                ) : (
                  <Smartphone className="w-3.5 h-3.5" aria-hidden="true" />
                )}
                {isTestingVoice ? 'Testing Your Voice...' : 'Test My Voice'}
              </button>
            </div>

            {previewError && (
              <div className="text-xs text-[#FCA5A5] bg-[#2A1414] border border-[#6E2A2A] rounded px-3 py-2">
                {previewError}
              </div>
            )}

            {previewResult && (
              <div className="space-y-3 pt-1" data-testid="voice-dna-preview-output">
                {/* Sample Instagram Story Sequence */}
                <div className="bg-[#0D1418] border border-[#1E313B] rounded-md p-3.5 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[10px] font-mono uppercase tracking-wider text-[#F28C28]">
                      Sample Instagram Story Sequence · {previewResult.storyTitle}
                    </span>
                    <span className="text-[10px] font-mono text-[#7D939E]">
                      {previewResult.storySequence.length} frames
                    </span>
                  </div>
                  <ol className="space-y-2">
                    {previewResult.storySequence.map((frame) => (
                      <li
                        key={frame.frameNumber}
                        className="p-2.5 rounded bg-[#090F13] border border-[#1A2830] space-y-1"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[10px] font-mono font-semibold text-[#F28C28]">
                            Frame {frame.frameNumber}
                          </span>
                          <span className="text-[10px] font-mono text-[#8CA0AB]">
                            {frame.frameType}
                          </span>
                        </div>
                        <p className="text-[11px] text-[#7D939E]">{frame.visualOrClip}</p>
                        <p className="text-xs text-[#F1F5F6] font-medium leading-relaxed">
                          {frame.onScreenOrSpoken}
                        </p>
                        {frame.optionalSticker && frame.optionalSticker.trim() && (
                          <p className="text-[11px] font-mono text-[#2BB3C0]">
                            Sticker: {frame.optionalSticker}
                          </p>
                        )}
                      </li>
                    ))}
                  </ol>
                </div>

                {/* Sample YouTuMax AI Agent Reply */}
                <div className="bg-[#0D1418] border border-[#1E313B] rounded-md p-3.5 space-y-1.5">
                  <span className="text-[10px] font-mono uppercase tracking-wider text-[#2BB3C0]">
                    Sample YouTuMax AI Agent Reply (In Your Voice)
                  </span>
                  <p className="text-xs text-[#E2EBEF] leading-relaxed whitespace-pre-wrap">
                    {previewResult.copilotReply}
                  </p>
                </div>
              </div>
            )}
          </section>
        </div>
      )}

      {/* Self-Cleaning Creator Brain Memory (Always Visible in Voice DNA Settings) */}
      <section
        data-testid="creator-memory-panel"
        className="bg-[#090F13] border border-[#1E313B] rounded-lg p-4 space-y-4"
      >
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <Brain className="w-4 h-4 text-[#2BB3C0]" aria-hidden="true" />
              <h3 className="text-sm font-semibold text-[#F1F5F6]">
                Creator Memory (Self-Cleaning Creator Brain)
              </h3>
            </div>
            <p className="text-xs text-[#8CA0AB] leading-relaxed max-w-2xl">
              Distilled rules injected into your static prompt prefix right after Voice DNA. Automatically deduplicates overlapping habits, replaces conflicting older rules when your style evolves, and stays strictly capped at {MAX_CREATOR_MEMORY_RULES} rules / {MAX_CREATOR_MEMORY_WORDS} words so implicit prefix caching stays hot.
            </p>
          </div>
          <div
            data-testid="creator-memory-cap-badge"
            className="inline-flex items-center gap-2 px-2.5 py-1 rounded-md bg-[#0D161C] border border-[#24353F] text-[11px] font-mono text-[#7DE3ED] shrink-0"
          >
            <span>
              {activeMemoryRuleCount} / {MAX_CREATOR_MEMORY_RULES} rules
            </span>
            <span className="text-[#4E6470]">·</span>
            <span>
              {activeMemoryWordCount} / {MAX_CREATOR_MEMORY_WORDS} words
            </span>
          </div>
        </div>

        {/* Add Rule Form */}
        <form
          onSubmit={(e) => void handleAddCreatorMemoryRule(e)}
          className="bg-[#0D1418] border border-[#1A2830] rounded-md p-3 space-y-2.5"
        >
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
            <div className="sm:w-[220px] shrink-0">
              <ObsidianSelect
                data-testid="creator-memory-category-select"
                ariaLabel="Creator Memory Rule Category"
                size="sm"
                value={memoryCategoryInput}
                onChange={(nextVal) => setMemoryCategoryInput(nextVal as CreatorMemoryCategory)}
                options={[
                  { value: 'provenPatterns', label: 'Proven Pattern (What Works)' },
                  { value: 'avoidList', label: 'Avoid List (Flops & Dislikes)' },
                  { value: 'activeContext', label: 'Active Context (Gear, Pillars, Goal)' },
                ]}
              />
            </div>
            <input
              type="text"
              data-testid="creator-memory-rule-input"
              value={memoryTextInput}
              onChange={(e) => {
                setMemoryTextInput(e.target.value);
                setMemoryFeedback(null);
              }}
              placeholder="Add a rule (e.g., 'Never use emojis in captions' or 'Open with a 2-second visual contrast cut')..."
              className="flex-1 px-3 py-2 text-xs bg-[#090F13] border border-[#24353F] focus:border-[#2BB3C0] rounded-md text-[#F1F5F6] placeholder-[#526873] outline-none"
            />
            <button
              type="button"
              data-testid="creator-memory-pin-toggle"
              onClick={() => setMemoryPinInput((prev) => !prev)}
              title="Pin rule so auto-pruning never removes it"
              className={`inline-flex items-center justify-center gap-1 px-2.5 py-2 rounded-md border text-xs font-medium transition-colors cursor-pointer shrink-0 ${
                memoryPinInput
                  ? 'bg-[#2BB3C0]/15 border-[#2BB3C0] text-[#7DE3ED]'
                  : 'bg-[#090F13] border-[#24353F] text-[#8CA0AB] hover:text-[#F1F5F6]'
              }`}
            >
              <Pin className="w-3.5 h-3.5" aria-hidden="true" />
              <span>{memoryPinInput ? 'Pinned' : 'Pin'}</span>
            </button>
            <button
              type="submit"
              data-testid="creator-memory-add-btn"
              disabled={!memoryTextInput.trim() || isMergingMemory}
              className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-[#070B0E] bg-[#2BB3C0] hover:bg-[#49C8D4] rounded-md transition-colors cursor-pointer disabled:opacity-50 shrink-0"
            >
              {isMergingMemory ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" aria-hidden="true" />
              ) : (
                <Plus className="w-3.5 h-3.5" aria-hidden="true" />
              )}
              <span>Add to Creator Brain</span>
            </button>
          </div>
          {memoryFeedback && (
            <div
              data-testid="creator-memory-feedback"
              className="text-[11px] font-mono text-[#6EE7B7] bg-[#10B981]/10 border border-[#10B981]/30 rounded px-2.5 py-1.5"
            >
              {memoryFeedback}
            </div>
          )}
        </form>

        {/* Three Categorized Rule Columns */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
          {(
            [
              {
                key: 'provenPatterns' as CreatorMemoryCategory,
                title: 'Proven Patterns',
                subtitle: 'Winning hooks, pacing & formats',
                accent: 'text-[#6EE7B7]',
                borderAccent: 'border-[#10B981]/30',
              },
              {
                key: 'avoidList' as CreatorMemoryCategory,
                title: 'Avoid List',
                subtitle: 'Flop patterns & user dislikes',
                accent: 'text-[#FCA5A5]',
                borderAccent: 'border-[#EF4444]/30',
              },
              {
                key: 'activeContext' as CreatorMemoryCategory,
                title: 'Active Context',
                subtitle: 'Saved camera gear, pillars & goals',
                accent: 'text-[#7DE3ED]',
                borderAccent: 'border-[#2BB3C0]/30',
              },
            ] as const
          ).map((bucket) => {
            const items = activeCreatorMemory[bucket.key];
            return (
              <div
                key={bucket.key}
                data-testid={`creator-memory-bucket-${bucket.key}`}
                className="bg-[#0D1418] border border-[#1A2830] rounded-md p-3 flex flex-col justify-between space-y-2.5"
              >
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2 border-b border-[#1A2830] pb-2">
                    <div>
                      <h4 className={`text-xs font-semibold ${bucket.accent}`}>{bucket.title}</h4>
                      <p className="text-[10px] text-[#7D939E]">{bucket.subtitle}</p>
                    </div>
                    <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-[#090F13] border border-[#24353F] text-[#8CA0AB]">
                      {items.length}
                    </span>
                  </div>

                  {items.length === 0 ? (
                    <p className="text-[11px] text-[#647A85] italic py-3">
                      No rules in {bucket.title.toLowerCase()} yet.
                    </p>
                  ) : (
                    <ul className="space-y-2">
                      {items.map((rule) => {
                        const isEditing = editingRuleId === rule.id;
                        return (
                          <li
                            key={rule.id}
                            data-testid="creator-memory-rule-item"
                            data-rule-category={bucket.key}
                            className={`p-2 rounded bg-[#090F13] border ${
                              rule.pinned ? bucket.borderAccent : 'border-[#1A2830]'
                            } space-y-1.5`}
                          >
                            {isEditing ? (
                              <div className="space-y-1.5">
                                <input
                                  type="text"
                                  data-testid="creator-memory-edit-input"
                                  value={editingRuleText}
                                  onChange={(e) => setEditingRuleText(e.target.value)}
                                  className="w-full px-2 py-1 text-xs bg-[#0D1418] border border-[#2BB3C0] rounded text-[#F1F5F6] outline-none"
                                />
                                <div className="flex items-center justify-end gap-1.5">
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setEditingRuleId(null);
                                      setEditingRuleText('');
                                    }}
                                    className="px-2 py-0.5 text-[10px] rounded bg-[#162229] text-[#8CA0AB] hover:text-[#F1F5F6] cursor-pointer"
                                  >
                                    Cancel
                                  </button>
                                  <button
                                    type="button"
                                    data-testid="creator-memory-save-edit-btn"
                                    onClick={() => handleSaveEditedMemoryRule(bucket.key, rule)}
                                    className="px-2 py-0.5 text-[10px] font-semibold rounded bg-[#2BB3C0] text-[#070B0E] cursor-pointer"
                                  >
                                    Save
                                  </button>
                                </div>
                              </div>
                            ) : (
                              <>
                                <p
                                  data-testid="creator-memory-rule-text"
                                  className="text-xs text-[#E2EBEF] leading-snug break-words"
                                >
                                  {rule.text}
                                </p>
                                <div className="flex items-center justify-between gap-2 pt-0.5">
                                  <span className="text-[10px] font-mono text-[#647A85]">
                                    {rule.source === 'bright_data'
                                      ? 'Bright Data Sync'
                                      : rule.source === 'settings'
                                      ? 'Workspace Sync'
                                      : rule.source === 'flop_feedback'
                                      ? 'Flop Rescue'
                                      : 'Explicit Rule'}
                                  </span>
                                  <div className="flex items-center gap-1">
                                    <button
                                      type="button"
                                      data-testid="creator-memory-pin-btn"
                                      onClick={() => handleTogglePinMemoryRule(bucket.key, rule.id)}
                                      title={rule.pinned ? 'Unpin rule' : 'Pin rule'}
                                      className={`p-1 rounded transition-colors cursor-pointer ${
                                        rule.pinned
                                          ? 'text-[#2BB3C0] bg-[#2BB3C0]/15'
                                          : 'text-[#647A85] hover:text-[#C6D4DB]'
                                      }`}
                                    >
                                      <Pin className="w-3 h-3" aria-hidden="true" />
                                    </button>
                                    <button
                                      type="button"
                                      data-testid="creator-memory-edit-btn"
                                      onClick={() => {
                                        setEditingRuleId(rule.id);
                                        setEditingRuleText(rule.text);
                                      }}
                                      title="Edit rule"
                                      className="p-1 rounded text-[#647A85] hover:text-[#C6D4DB] transition-colors cursor-pointer"
                                    >
                                      <Edit3 className="w-3 h-3" aria-hidden="true" />
                                    </button>
                                    <button
                                      type="button"
                                      data-testid="creator-memory-delete-btn"
                                      onClick={() => handleDeleteMemoryRule(bucket.key, rule.id)}
                                      title="Delete rule"
                                      className="p-1 rounded text-[#647A85] hover:text-[#FCA5A5] transition-colors cursor-pointer"
                                    >
                                      <Trash2 className="w-3 h-3" aria-hidden="true" />
                                    </button>
                                  </div>
                                </div>
                              </>
                            )}
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
};
