import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Camera,
  Check,
  CheckSquare,
  ChevronLeft,
  ChevronRight,
  Eye,
  ListChecks,
  Loader2,
  Mic,
  MicOff,
  Pause,
  Play,
  RotateCcw,
  Sparkles,
  Square,
  Sun,
  VideoOff,
  X,
} from 'lucide-react';
import type {
  ScriptBlueprint,
  TimelineBeat,
  VideoAnalysisResult,
  VisualBlueprintScene,
} from '../types/script';
import { LAYER_CLASS } from '../utils/layerScale';
import { OverlayPortal } from './OverlayPortal';
import { aiFetch } from '../utils/aiClientUtils';
import { emitEcosystemEvent } from '../utils/ecosystemBus';
import {
  type FilmingShotStatus,
  extractBrollChecklist,
  getScriptStage,
  normalizeFilmingChecklistMap,
  parseBeatDurationSeconds,
} from '../utils/workflowUtils';
import {
  detectFilmingVoiceCommand,
  matchSpokenTeleprompterProgress,
} from '../utils/teleprompterSyncUtils';
import {
  SETUP_GROUP_META,
  formatSceneRangeBadge,
  groupBlueprintScenesBySetup,
  normalizeVisualBlueprintResult,
} from '../utils/visualBlueprintUtils';

interface FilmingModeModalProps {
  script: ScriptBlueprint | null;
  visualBlueprint?: VideoAnalysisResult | null;
  initialOrderMode?: 'chronological' | 'setup-grouped';
  seriesModeEnabled?: boolean;
  onClose: () => void;
  onMarkShot: (script: ScriptBlueprint) => void;
}

type FontSizePreset = 'md' | 'lg' | 'xl';

interface FrameCheckResult {
  score: number;
  verdict: string;
  framingFix: string;
  lightingFix: string;
  spokenCallout: string;
}

const CHECKLIST_STORAGE_PREFIX = 'youtumax_filming_checks_v1:';
const LEGACY_CHECKLIST_STORAGE_PREFIX = 'cutline_filming_checks_v1:';

function loadCheckedIds(scriptId: string): Record<string, FilmingShotStatus> {
  try {
    const raw =
      window.localStorage.getItem(`${CHECKLIST_STORAGE_PREFIX}${scriptId}`) ??
      window.localStorage.getItem(`${LEGACY_CHECKLIST_STORAGE_PREFIX}${scriptId}`);
    if (!raw) return {};
    return normalizeFilmingChecklistMap(JSON.parse(raw));
  } catch {
    return {};
  }
}

export const FilmingModeModal: React.FC<FilmingModeModalProps> = ({
  script,
  visualBlueprint = null,
  initialOrderMode = 'chronological',
  seriesModeEnabled = false,
  onClose,
  onMarkShot,
}) => {
  const isBlueprintMode = !script && Boolean(visualBlueprint);
  const activeSessionKey = script
    ? script.id
    : visualBlueprint
      ? `bp_${visualBlueprint.id}`
      : '';

  const [blueprintOrderMode, setBlueprintOrderMode] = useState<'chronological' | 'setup-grouped'>(
    initialOrderMode
  );
  const [beatIndex, setBeatIndex] = useState(0);
  const [fontSize, setFontSize] = useState<FontSizePreset>('lg');
  const [showShotList, setShowShotList] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth >= 1024 : true
  );
  const [autoPaceRunning, setAutoPaceRunning] = useState(false);
  const [beatElapsedSec, setBeatElapsedSec] = useState(0);
  const [checkedMap, setCheckedMap] = useState<Record<string, FilmingShotStatus>>({});
  const [confirmingCompleteFilming, setConfirmingCompleteFilming] = useState(false);
  const [wakeLockActive, setWakeLockActive] = useState(false);

  // Voice-Tracked Teleprompter state
  const [voiceSyncActive, setVoiceSyncActive] = useState(false);
  const [matchedWordCount, setMatchedWordCount] = useState(0);
  const [voiceStatusMsg, setVoiceStatusMsg] = useState<string | null>(null);
  const [lastVoiceCmd, setLastVoiceCmd] = useState<string | null>(null);

  // Director's Eye Live Camera state
  const [directorEyeOpen, setDirectorEyeOpen] = useState(false);
  const [cameraReady, setCameraReady] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [showSafeZoneHud, setShowSafeZoneHud] = useState(true);
  const [isCheckingFrame, setIsCheckingFrame] = useState(false);
  const [frameFeedback, setFrameFeedback] = useState<FrameCheckResult | null>(null);

  const recognitionRef = useRef<any>(null);
  const videoElRef = useRef<HTMLVideoElement | null>(null);
  const camStreamRef = useRef<MediaStream | null>(null);
  const ttsAudioRef = useRef<HTMLAudioElement | null>(null);

  const normalizedBlueprint = useMemo(
    () => (visualBlueprint ? normalizeVisualBlueprintResult(visualBlueprint) : null),
    [visualBlueprint]
  );

  const voiceoverByScene = useMemo(() => {
    const map = new Map<number, string>();
    for (const line of normalizedBlueprint?.remixedVoiceover || []) {
      map.set(line.sceneNumber, line.spokenLine);
    }
    return map;
  }, [normalizedBlueprint?.remixedVoiceover]);

  const orderedBlueprintScenes: VisualBlueprintScene[] = useMemo(() => {
    const raw = normalizedBlueprint?.scenes || [];
    if (blueprintOrderMode === 'setup-grouped') {
      return groupBlueprintScenesBySetup(raw).flatMap((batch) => batch.scenes);
    }
    return raw;
  }, [normalizedBlueprint?.scenes, blueprintOrderMode]);

  const beats: TimelineBeat[] = useMemo(() => {
    if (script) return script.timeline ?? [];
    if (isBlueprintMode) {
      return orderedBlueprintScenes.map((sc) => {
        const voLine = voiceoverByScene.get(sc.sceneNumber) || '';
        return {
          id: `bp-scene-${sc.sceneNumber}`,
          timeSegment: formatSceneRangeBadge(sc.startSec, sc.endSec, sc.durationSec),
          section: `Scene ${sc.sceneNumber} · ${sc.setupGroup}`,
          visualCue: `${sc.shotSize} (${sc.cameraAngle}, ${sc.lensAndDepth}, ${sc.cameraMovement}) · Cut/Audio: ${sc.cutAndAudioTrigger} · Tip: ${sc.soloCreatorTip}`,
          onScreenText: sc.onScreenText && sc.onScreenText !== 'None' ? sc.onScreenText : '',
          spokenScript:
            voLine ||
            sc.yourRecreation ||
            sc.actionAndSubject ||
            'Match reference framing and movement.',
        };
      });
    }
    return [];
  }, [script, isBlueprintMode, orderedBlueprintScenes, voiceoverByScene]);

  const safeIndex = Math.min(beatIndex, Math.max(0, beats.length - 1));
  const currentBeat = beats[safeIndex] ?? null;
  const currentBlueprintScene = isBlueprintMode
    ? orderedBlueprintScenes[safeIndex] ?? null
    : null;
  const currentBeatDuration = currentBlueprintScene
    ? Math.max(1, currentBlueprintScene.durationSec)
    : currentBeat
      ? parseBeatDurationSeconds(currentBeat.timeSegment)
      : 6;

  const matchedWordCountRef = useRef(0);
  matchedWordCountRef.current = matchedWordCount;
  const currentBeatRef = useRef(currentBeat);
  currentBeatRef.current = currentBeat;
  const safeIndexRef = useRef(safeIndex);
  safeIndexRef.current = safeIndex;
  const beatsLenRef = useRef(beats.length);
  beatsLenRef.current = beats.length;

  useEffect(() => {
    if (visualBlueprint) {
      setBlueprintOrderMode(initialOrderMode);
    }
  }, [visualBlueprint?.id, initialOrderMode]);

  useEffect(() => {
    if (!activeSessionKey) return;
    setBeatIndex(0);
    setAutoPaceRunning(false);
    setBeatElapsedSec(0);
    setMatchedWordCount(0);
    setFrameFeedback(null);
    setConfirmingCompleteFilming(false);
    setCheckedMap(loadCheckedIds(activeSessionKey));
    if (typeof window !== 'undefined') {
      setShowShotList(window.innerWidth >= 1024);
    }
  }, [activeSessionKey]);

  // Screen Wake Lock: keep phone/tablet display awake during hands-free shoot days
  useEffect(() => {
    if (!activeSessionKey || typeof navigator === 'undefined') return;
    const wakeLockApi = (
      navigator as Navigator & {
        wakeLock?: {
          request: (type: 'screen') => Promise<{
            released?: boolean;
            release: () => Promise<void>;
            addEventListener?: (type: string, listener: () => void) => void;
          }>;
        };
      }
    ).wakeLock;
    if (!wakeLockApi || typeof wakeLockApi.request !== 'function') {
      setWakeLockActive(false);
      return;
    }

    let cancelled = false;
    let sentinel: {
      released?: boolean;
      release: () => Promise<void>;
      addEventListener?: (type: string, listener: () => void) => void;
    } | null = null;

    const acquireWakeLock = async () => {
      if (cancelled || document.visibilityState !== 'visible') return;
      try {
        const nextSentinel = await wakeLockApi.request('screen');
        if (cancelled) {
          await nextSentinel.release().catch(() => {});
          return;
        }
        sentinel = nextSentinel;
        setWakeLockActive(true);
        nextSentinel.addEventListener?.('release', () => {
          if (!cancelled) setWakeLockActive(false);
        });
      } catch {
        if (!cancelled) setWakeLockActive(false);
      }
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') {
        void acquireWakeLock();
      }
    };

    void acquireWakeLock();
    document.addEventListener('visibilitychange', handleVisibilityChange);

    return () => {
      cancelled = true;
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      if (sentinel && !sentinel.released) {
        void sentinel.release().catch(() => {});
      }
      sentinel = null;
      setWakeLockActive(false);
    };
  }, [activeSessionKey]);

  // Reset matched word cursor when beat changes
  useEffect(() => {
    setMatchedWordCount(0);
  }, [safeIndex]);

  const checklist = useMemo(() => {
    if (script) return extractBrollChecklist(script);
    if (isBlueprintMode) {
      return orderedBlueprintScenes.map((sc) => ({
        id: `bp-shot-${sc.sceneNumber}`,
        beatLabel: `Scene ${sc.sceneNumber} · ${formatSceneRangeBadge(
          sc.startSec,
          sc.endSec,
          sc.durationSec
        )} · ${SETUP_GROUP_META[sc.setupGroup].shortLabel}`,
        label: sc.yourRecreation?.trim()
          ? `${sc.yourRecreation} (${sc.cutAndAudioTrigger})`
          : `${sc.actionAndSubject} · ${sc.shotSize} (${sc.cameraMovement})`,
        sceneNumber: sc.sceneNumber,
        setupGroup: sc.setupGroup,
        thumb: sc.customImageDataUrl || sc.thumbnailDataUrl || '',
        cutTrigger: sc.cutAndAudioTrigger,
        voLine: voiceoverByScene.get(sc.sceneNumber) || '',
      }));
    }
    return [];
  }, [script, isBlueprintMode, orderedBlueprintScenes, voiceoverByScene]);

  useEffect(() => {
    if (!activeSessionKey) return;
    try {
      window.localStorage.setItem(
        `${CHECKLIST_STORAGE_PREFIX}${activeSessionKey}`,
        JSON.stringify(checkedMap)
      );
    } catch {
      // ignore quota errors
    }
  }, [activeSessionKey, checkedMap]);

  // Auto-pace teleprompter beat timer
  useEffect(() => {
    if (!activeSessionKey || !autoPaceRunning || !currentBeat) return;
    const interval = window.setInterval(() => {
      setBeatElapsedSec((prev) => {
        const next = prev + 0.1;
        if (next >= currentBeatDuration) {
          if (safeIndex < beats.length - 1) {
            setBeatIndex((idx) => Math.min(beats.length - 1, idx + 1));
            return 0;
          }
          setAutoPaceRunning(false);
          return currentBeatDuration;
        }
        return next;
      });
    }, 100);
    return () => window.clearInterval(interval);
  }, [activeSessionKey, autoPaceRunning, currentBeat, currentBeatDuration, safeIndex, beats.length]);

  const speakDirectorCallout = useCallback(async (text: string) => {
    if (!text.trim()) return;
    try {
      if (ttsAudioRef.current) {
        ttsAudioRef.current.pause();
        ttsAudioRef.current = null;
      }
      const res = await aiFetch('/api/audio/tts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text, voiceName: 'Fenrir' }),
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
        const u = new SpeechSynthesisUtterance(text);
        u.rate = 1.04;
        window.speechSynthesis.speak(u);
      } catch {
        // ignore
      }
    }
  }, []);

  const handleCheckMyFrame = useCallback(async () => {
    const video = videoElRef.current;
    if (!video || video.readyState < 2 || isCheckingFrame) return;
    setIsCheckingFrame(true);
    setCameraError(null);

    try {
      const canvas = document.createElement('canvas');
      const targetW = 640;
      const aspect = video.videoHeight > 0 ? video.videoHeight / video.videoWidth : 9 / 16;
      canvas.width = targetW;
      canvas.height = Math.round(targetW * aspect);
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('Canvas unavailable.');
      ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
      const dataUrl = canvas.toDataURL('image/jpeg', 0.78);
      const imageBase64 = dataUrl.split(',')[1] || '';

      const res = await aiFetch('/api/director/check-frame', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          imageBase64,
          mimeType: 'image/jpeg',
          goal: currentBeatRef.current?.visualCue || script?.studioSetup?.framingAndLighting || '',
          beatSection: currentBeatRef.current?.section || '',
        }),
      });
      const data = (await res.json()) as FrameCheckResult & { error?: string };
      if (!res.ok) throw new Error(data.error || 'Frame check failed.');
      setFrameFeedback(data);
      if (data.spokenCallout) {
        void speakDirectorCallout(data.spokenCallout);
      }
    } catch (err) {
      setCameraError(err instanceof Error ? err.message : 'Frame analysis failed.');
    } finally {
      setIsCheckingFrame(false);
    }
  }, [isCheckingFrame, script?.studioSetup?.framingAndLighting, speakDirectorCallout]);

  const handleCheckFrameRef = useRef(handleCheckMyFrame);
  handleCheckFrameRef.current = handleCheckMyFrame;

  // Manage Director's Eye camera stream lifecycle
  useEffect(() => {
    if (!directorEyeOpen) {
      if (camStreamRef.current) {
        camStreamRef.current.getTracks().forEach((t) => t.stop());
        camStreamRef.current = null;
      }
      setCameraReady(false);
      return;
    }

    let cancelled = false;
    setCameraError(null);
    if (!navigator.mediaDevices?.getUserMedia) {
      setCameraError('Camera access is unavailable in this browser.');
      return;
    }

    navigator.mediaDevices
      .getUserMedia({ video: { facingMode: 'user', width: { ideal: 1080 }, height: { ideal: 1920 } }, audio: false })
      .then((stream) => {
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        camStreamRef.current = stream;
        if (videoElRef.current) {
          videoElRef.current.srcObject = stream;
        }
        setCameraReady(true);
      })
      .catch((err) => {
        if (!cancelled) {
          setCameraError(
            err instanceof Error ? err.message : 'Allow camera permission for Director Eye.'
          );
        }
      });

    return () => {
      cancelled = true;
      if (camStreamRef.current) {
        camStreamRef.current.getTracks().forEach((t) => t.stop());
        camStreamRef.current = null;
      }
    };
  }, [directorEyeOpen]);

  // Voice-Tracked Teleprompter SpeechRecognition lifecycle
  useEffect(() => {
    if (!voiceSyncActive || !activeSessionKey) {
      if (recognitionRef.current) {
        try {
          recognitionRef.current.onend = null;
          recognitionRef.current.stop();
        } catch {
          // ignore
        }
        recognitionRef.current = null;
      }
      return;
    }

    const SpeechRec =
      (window as unknown as { SpeechRecognition?: any; webkitSpeechRecognition?: any })
        .SpeechRecognition ||
      (window as unknown as { webkitSpeechRecognition?: any }).webkitSpeechRecognition;

    if (!SpeechRec) {
      setVoiceStatusMsg('Speech recognition unsupported here — use manual Pace or arrows.');
      setVoiceSyncActive(false);
      return;
    }

    const rec = new SpeechRec();
    rec.continuous = true;
    rec.interimResults = true;
    rec.lang = 'en-US';

    rec.onresult = (event: any) => {
      let latestChunk = '';
      for (let i = event.resultIndex; i < event.results.length; i++) {
        latestChunk += ` ${event.results[i][0]?.transcript || ''}`;
      }
      const clean = latestChunk.trim();
      if (!clean) return;

      const cmd = detectFilmingVoiceCommand(clean);
      if (cmd === 'next_beat') {
        setLastVoiceCmd('Command: Next Beat');
        setBeatElapsedSec(0);
        setBeatIndex((prev) => Math.min(beatsLenRef.current - 1, prev + 1));
        return;
      }
      if (cmd === 'prev_beat') {
        setLastVoiceCmd('Command: Previous Beat');
        setBeatElapsedSec(0);
        setBeatIndex((prev) => Math.max(0, prev - 1));
        return;
      }
      if (cmd === 'restart_beat') {
        setLastVoiceCmd('Command: Take Two (Reset Beat)');
        setMatchedWordCount(0);
        setBeatElapsedSec(0);
        return;
      }
      if (cmd === 'check_frame') {
        setLastVoiceCmd('Command: Check My Frame');
        setDirectorEyeOpen(true);
        window.setTimeout(() => void handleCheckFrameRef.current(), 400);
        return;
      }

      const beatText = currentBeatRef.current?.spokenScript || '';
      if (!beatText) return;
      const progress = matchSpokenTeleprompterProgress(
        beatText,
        clean,
        matchedWordCountRef.current
      );
      setMatchedWordCount(progress.matchedWordCount);
      if (progress.didRewind) {
        setVoiceStatusMsg('Rewound to opener...');
      } else if (progress.shouldAdvanceBeat && safeIndexRef.current < beatsLenRef.current - 1) {
        setVoiceStatusMsg('Beat complete → Next');
        setBeatElapsedSec(0);
        setBeatIndex((prev) => Math.min(beatsLenRef.current - 1, prev + 1));
      } else {
        setVoiceStatusMsg('Listening & tracking pace...');
      }
    };

    rec.onerror = () => {
      setVoiceStatusMsg('Mic idle — tap Voice Track to resume');
    };

    rec.onend = () => {
      if (voiceSyncActive) {
        try {
          rec.start();
        } catch {
          // ignore restart error
        }
      }
    };

    try {
      rec.start();
      setVoiceStatusMsg('Voice-Tracked Teleprompter LIVE');
      recognitionRef.current = rec;
    } catch {
      setVoiceStatusMsg('Could not access microphone for teleprompter.');
      setVoiceSyncActive(false);
    }

    return () => {
      try {
        rec.onend = null;
        rec.stop();
      } catch {
        // ignore
      }
      recognitionRef.current = null;
    };
  }, [voiceSyncActive, activeSessionKey]);

  // Stop hardware cleanly on unmount
  useEffect(() => {
    return () => {
      if (ttsAudioRef.current) {
        ttsAudioRef.current.pause();
        ttsAudioRef.current = null;
      }
      if (camStreamRef.current) {
        camStreamRef.current.getTracks().forEach((t) => t.stop());
      }
    };
  }, []);

  // Keyboard shortcuts
  useEffect(() => {
    if (!activeSessionKey) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        setBeatElapsedSec(0);
        setBeatIndex((prev) => Math.min(beats.length - 1, prev + 1));
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        setBeatElapsedSec(0);
        setBeatIndex((prev) => Math.max(0, prev - 1));
      } else if (e.key === ' ') {
        const tag = (e.target as HTMLElement | null)?.tagName;
        if (tag !== 'BUTTON' && tag !== 'INPUT') {
          e.preventDefault();
          setAutoPaceRunning((prev) => !prev);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activeSessionKey, beats.length, onClose]);

  if (!script && !normalizedBlueprint) return null;

  const modalTitle = script ? script.title || 'Untitled Script' : normalizedBlueprint?.fileName || 'Visual Blueprint Shoot';
  const checkedCount = checklist.filter((item) => checkedMap[item.id] === 'done').length;
  const retakeCount = checklist.filter((item) => checkedMap[item.id] === 'retake').length;
  const stage = script ? getScriptStage(script) : 'scripted';
  const alreadyShot = script ? stage === 'shot' || stage === 'edited' || stage === 'posted' : false;

  const spokenSizeClass =
    fontSize === 'xl'
      ? 'text-3xl sm:text-5xl leading-[1.22]'
      : fontSize === 'lg'
        ? 'text-2xl sm:text-4xl leading-[1.28]'
        : 'text-xl sm:text-2xl leading-[1.38]';

  const words = (currentBeat?.spokenScript || '').trim().split(/\s+/).filter(Boolean);
  const pacePercent =
    voiceSyncActive && words.length > 0
      ? Math.min(100, Math.round((matchedWordCount / words.length) * 100))
      : Math.min(100, Math.round((beatElapsedSec / Math.max(1, currentBeatDuration)) * 100));

  return (
    <OverlayPortal tier="MODAL_DIALOG" overlayId="filming-mode-modal" onForceClose={onClose} lockScroll>
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Shoot-Day Filming Mode: ${modalTitle}`}
      data-testid="filming-mode-modal"
      className={`fixed inset-0 h-[100dvh] ${LAYER_CLASS.MODAL_DIALOG} bg-[#05080A] text-[#F1F5F6] flex flex-col overflow-hidden`}
    >
      {/* Top Distraction-Free Control Bar */}
      <header className="border-b border-[#1A2830] bg-[#090F13] px-3.5 sm:px-6 pt-safe-header pb-3 flex flex-wrap items-center justify-between gap-2.5 shrink-0">
        <div className="flex items-center gap-2.5 min-w-0 max-w-full">
          <button
            type="button"
            onClick={onClose}
            aria-label="Exit Filming Mode"
            className="inline-flex items-center gap-1.5 min-h-[36px] px-3 py-1.5 text-xs font-medium text-[#D7E2E7] bg-[#111B21] hover:bg-[#17242C] border border-[#24353F] rounded-md cursor-pointer whitespace-nowrap shrink-0"
          >
            <X className="w-3.5 h-3.5" aria-hidden="true" />
            Exit
          </button>
          <div className="min-w-0">
            <div className="flex items-center gap-2 text-[11px] font-mono tabular-nums text-[#2BB3C0] truncate">
              <span className="truncate">
                {isBlueprintMode ? 'BLUEPRINT FILMING MODE' : 'FILMING MODE'}
                {script && seriesModeEnabled ? ` · DAY ${script.dayNumber}/${script.seriesTotal}` : ''} ·{' '}
                {isBlueprintMode ? 'SHOT' : 'BEAT'} {safeIndex + 1}/{Math.max(1, beats.length)}
              </span>
              {wakeLockActive && (
                <span
                  data-testid="filming-wake-lock-badge"
                  title="Screen Wake Lock active — display will stay awake during filming"
                  className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-[#0C211B] border border-[#34D399]/40 text-[10px] text-[#6EE7B7] shrink-0"
                >
                  <Sun className="w-2.5 h-2.5" aria-hidden="true" />
                  Awake
                </span>
              )}
            </div>
            <h2 className="font-display text-base sm:text-lg font-bold text-[#F1F5F6] truncate">
              {modalTitle}
            </h2>
          </div>
        </div>

        <div className="w-full sm:w-auto flex flex-wrap items-center gap-1.5 sm:gap-2">
          {/* Font Scale Control */}
          <div
            className="inline-flex items-center bg-[#0D1418] border border-[#24353F] rounded-md p-0.5"
            role="group"
            aria-label="Teleprompter text size"
          >
            {(['md', 'lg', 'xl'] as FontSizePreset[]).map((sz) => (
              <button
                key={sz}
                type="button"
                onClick={() => setFontSize(sz)}
                aria-pressed={fontSize === sz}
                className={`px-1.5 sm:px-2 py-1 text-[11px] font-mono uppercase rounded cursor-pointer ${
                  fontSize === sz
                    ? 'bg-[#2BB3C0] text-[#070B0E] font-bold'
                    : 'text-[#8CA0AB] hover:text-[#F1F5F6]'
                }`}
              >
                {sz === 'md' ? 'M' : sz === 'lg' ? 'L' : 'XL'}
              </button>
            ))}
          </div>

          <button
            type="button"
            data-testid="filming-voice-track-btn"
            aria-pressed={voiceSyncActive}
            onClick={() => setVoiceSyncActive((prev) => !prev)}
            className={`inline-flex items-center gap-1 px-2.5 sm:px-3 py-1.5 text-[11px] sm:text-xs font-semibold rounded-md border transition-colors cursor-pointer whitespace-nowrap ${
              voiceSyncActive
                ? 'bg-[#34D399] text-[#070B0E] border-[#34D399]'
                : 'bg-[#111B21] text-[#D7E2E7] border-[#24353F] hover:border-[#34D399]'
            }`}
          >
            {voiceSyncActive ? (
              <Mic className="w-3.5 h-3.5 animate-pulse" aria-hidden="true" />
            ) : (
              <MicOff className="w-3.5 h-3.5" aria-hidden="true" />
            )}
            <span>{voiceSyncActive ? 'Voice Track ON' : 'Voice Track'}</span>
          </button>

          <button
            type="button"
            data-testid="filming-director-eye-btn"
            aria-pressed={directorEyeOpen}
            onClick={() => setDirectorEyeOpen((prev) => !prev)}
            className={`inline-flex items-center gap-1 px-2.5 sm:px-3 py-1.5 text-[11px] sm:text-xs font-semibold rounded-md border transition-colors cursor-pointer whitespace-nowrap ${
              directorEyeOpen
                ? 'bg-[#2BB3C0] text-[#070B0E] border-[#2BB3C0]'
                : 'bg-[#111B21] text-[#D7E2E7] border-[#24353F] hover:border-[#2BB3C0]'
            }`}
          >
            <Eye className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Director Eye</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setBeatElapsedSec(0);
              setAutoPaceRunning((prev) => !prev);
            }}
            className={`inline-flex items-center gap-1 px-2 sm:px-3 py-1.5 text-[11px] sm:text-xs font-semibold rounded-md border transition-colors cursor-pointer whitespace-nowrap ${
              autoPaceRunning
                ? 'bg-[#2BB3C0] text-[#070B0E] border-[#2BB3C0]'
                : 'bg-[#111B21] text-[#D7E2E7] border-[#24353F] hover:border-[#2BB3C0]'
            }`}
          >
            {autoPaceRunning ? (
              <>
                <Pause className="w-3.5 h-3.5" aria-hidden="true" />
                Pause
              </>
            ) : (
              <>
                <Play className="w-3.5 h-3.5" aria-hidden="true" />
                Pace
              </>
            )}
          </button>

          <button
            type="button"
            data-testid="filming-shots-counter-btn"
            onClick={() => setShowShotList((prev) => !prev)}
            aria-expanded={showShotList}
            className={`inline-flex items-center gap-1 px-2 sm:px-3 py-1.5 text-[11px] sm:text-xs font-medium rounded-md border transition-colors cursor-pointer whitespace-nowrap ${
              showShotList
                ? 'bg-[#10242A] text-[#7DE3ED] border-[#2BB3C0]/55'
                : 'bg-[#111B21] text-[#D7E2E7] border-[#24353F]'
            }`}
          >
            <ListChecks className="w-3.5 h-3.5" aria-hidden="true" />
            Shots {checkedCount}/{checklist.length}
          </button>

          {script ? (
            <button
              type="button"
              data-testid="filming-complete-mark-shot-btn"
              onClick={() => {
                if (checklist.length > 0 && checkedCount < checklist.length) {
                  setConfirmingCompleteFilming(true);
                  return;
                }
                onMarkShot(script);
                emitEcosystemEvent('scripts:updated', {
                  source: 'filming-mode',
                  scriptId: script.id,
                });
                emitEcosystemEvent('timeline:updated', {
                  source: 'filming-mode',
                  scriptId: script.id,
                });
                onClose();
              }}
              className="inline-flex items-center gap-1 px-2.5 sm:px-3.5 py-1.5 text-[11px] sm:text-xs font-semibold text-[#070B0E] bg-[#F28C28] hover:bg-[#FF9E3D] rounded-md transition-colors cursor-pointer whitespace-nowrap ml-auto sm:ml-0"
            >
              <Check className="w-3.5 h-3.5" aria-hidden="true" />
              {alreadyShot ? 'Filming Complete (Shot ✓)' : 'Complete Filming (Mark Script Shot)'}
            </button>
          ) : (
            <div
              role="group"
              aria-label="Blueprint shoot sequence"
              className="inline-flex items-center bg-[#0D1418] border border-[#24353F] rounded-md p-0.5 ml-auto sm:ml-0"
            >
              <button
                type="button"
                data-testid="filming-blueprint-order-chronological"
                onClick={() => {
                  setBlueprintOrderMode('chronological');
                  setBeatIndex(0);
                }}
                className={`px-2 py-1 text-[11px] font-medium rounded cursor-pointer whitespace-nowrap ${
                  blueprintOrderMode === 'chronological'
                    ? 'bg-[#F28C28] text-[#070B0E] font-bold'
                    : 'text-[#8CA0AB] hover:text-white'
                }`}
              >
                Chronological Edit Order
              </button>
              <button
                type="button"
                data-testid="filming-blueprint-order-setup"
                onClick={() => {
                  setBlueprintOrderMode('setup-grouped');
                  setBeatIndex(0);
                }}
                className={`px-2 py-1 text-[11px] font-medium rounded cursor-pointer whitespace-nowrap ${
                  blueprintOrderMode === 'setup-grouped'
                    ? 'bg-[#2BB3C0] text-[#070B0E] font-bold'
                    : 'text-[#8CA0AB] hover:text-white'
                }`}
              >
                Group by Camera Setup (Faster Solo Shoot)
              </button>
            </div>
          )}
        </div>
      </header>

      {script && confirmingCompleteFilming && checklist.length > 0 && checkedCount < checklist.length && (
        <div
          data-testid="filming-complete-confirm-bar"
          className="bg-[#1C140A] border-b border-[#F28C28]/50 px-3.5 sm:px-6 py-2.5 flex flex-wrap items-center justify-between gap-2.5 shrink-0"
        >
          <span className="text-xs text-[#F5D0A9]">
            <strong className="text-[#F28C28]">
              {checklist.length - checkedCount} of {checklist.length} shots
            </strong>{' '}
            are still unchecked ({checkedCount}/{checklist.length}). Mark all {checklist.length}{' '}
            shots completed and advance script stage to <strong>Shot</strong>?
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              data-testid="filming-confirm-check-all-btn"
              onClick={() => {
                const allChecked: Record<string, FilmingShotStatus> = {};
                checklist.forEach((item) => {
                  allChecked[item.id] = 'done';
                });
                setCheckedMap(allChecked);
                try {
                  window.localStorage.setItem(
                    `${CHECKLIST_STORAGE_PREFIX}${script.id}`,
                    JSON.stringify(allChecked)
                  );
                } catch {
                  // ignore storage errors
                }
                setConfirmingCompleteFilming(false);
                if (script) {
                  onMarkShot(script);
                  emitEcosystemEvent('scripts:updated', {
                    source: 'filming-mode',
                    scriptId: script.id,
                  });
                  emitEcosystemEvent('timeline:updated', {
                    source: 'filming-mode',
                    scriptId: script.id,
                  });
                }
                onClose();
              }}
              className="inline-flex items-center gap-1 px-3 py-1 text-xs font-semibold text-[#070B0E] bg-[#34D399] hover:bg-[#4ADE80] rounded-md cursor-pointer"
            >
              <Check className="w-3.5 h-3.5" aria-hidden="true" />
              Check All {checklist.length}/{checklist.length} &amp; Mark Shot
            </button>
            <button
              type="button"
              data-testid="filming-cancel-complete-btn"
              onClick={() => setConfirmingCompleteFilming(false)}
              className="px-2.5 py-1 text-xs font-medium text-[#D7E2E7] bg-[#111B21] hover:bg-[#17242C] border border-[#24353F] rounded-md cursor-pointer"
            >
              Keep Filming
            </button>
          </div>
        </div>
      )}

      {/* Main Split: Teleprompter Center + Director Eye / B-Roll Checklist Rail */}
      <div className="flex-1 min-h-0 flex flex-col lg:flex-row overflow-y-auto lg:overflow-hidden">
        {/* Teleprompter Stage */}
        <div className="flex-1 shrink-0 lg:shrink flex flex-col justify-between p-4 sm:p-8 lg:p-12 lg:min-h-0 lg:overflow-y-auto">
          {/* Beat Step Selector Dots */}
          <div className="flex flex-wrap items-center gap-1.5 pt-1">
            {beats.map((b, idx) => (
              <button
                key={b.id}
                type="button"
                onClick={() => {
                  setBeatIndex(idx);
                  setBeatElapsedSec(0);
                }}
                className={`px-2.5 py-1 text-xs font-mono tabular-nums rounded border transition-colors cursor-pointer ${
                  idx === safeIndex
                    ? 'bg-[#F28C28] text-[#070B0E] border-[#F28C28] font-bold'
                    : 'bg-[#0D1418] text-[#8CA0AB] border-[#1E2E37] hover:border-[#2BB3C0]'
                }`}
              >
                {idx + 1}. {b.section}
              </button>
            ))}
          </div>

          {voiceSyncActive && (voiceStatusMsg || lastVoiceCmd) && (
            <div className="mt-3 flex flex-wrap items-center justify-between gap-2 px-3 py-1.5 bg-[#0B1F19] border border-[#34D399]/40 rounded text-[11px] font-mono text-[#6EE7B7]">
              <span>
                {lastVoiceCmd ? `${lastVoiceCmd} · ` : ''}
                {voiceStatusMsg || 'Voice commands: "next beat", "take two", "check my frame"'}
              </span>
              <button
                type="button"
                onClick={() => setMatchedWordCount(0)}
                className="inline-flex items-center gap-1 text-[#34D399] hover:text-white cursor-pointer"
              >
                <RotateCcw className="w-3 h-3" />
                Reset Line
              </button>
            </div>
          )}

          {/* Active Beat Teleprompter Card */}
          {currentBeat ? (
            <div className="my-auto py-8 sm:py-10 max-w-3xl space-y-5">
              {currentBlueprintScene &&
                (currentBlueprintScene.customImageDataUrl || currentBlueprintScene.thumbnailDataUrl) && (
                  <div className="flex flex-col sm:flex-row items-start gap-4 rounded-xl border border-[#1E2E37] bg-[#090F13] p-3">
                    <img
                      src={
                        currentBlueprintScene.customImageDataUrl ||
                        currentBlueprintScene.thumbnailDataUrl
                      }
                      alt={`Reference frame for Scene ${currentBlueprintScene.sceneNumber}`}
                      className="w-40 aspect-video rounded-md object-cover border border-[#24353F] shrink-0"
                    />
                    <div className="space-y-1 text-xs">
                      <div className="font-mono text-[#7DE3ED] font-semibold">
                        Reference Frame · Scene #{currentBlueprintScene.sceneNumber}
                      </div>
                      <div className="text-[#E2EBEE]">{currentBlueprintScene.actionAndSubject}</div>
                      <div className="text-[#9BB0BC]">
                        {currentBlueprintScene.lightingAndFraming}
                      </div>
                    </div>
                  </div>
                )}

              <div className="flex flex-wrap items-center gap-3 text-xs font-mono tabular-nums text-[#8CA0AB]">
                <span className="text-[#2BB3C0] font-semibold uppercase">{currentBeat.section}</span>
                <span aria-hidden="true">·</span>
                <span>{currentBeat.timeSegment}</span>
                <span aria-hidden="true">·</span>
                <span>~{currentBeatDuration}s pace</span>
              </div>

              {currentBeat.onScreenText && (
                <div className="font-mono text-sm sm:text-base font-bold uppercase tracking-wider text-[#F28C28]">
                  ON-SCREEN TEXT: {currentBeat.onScreenText}
                </div>
              )}

              <p
                data-testid="filming-spoken-line"
                className={`font-sans font-semibold text-[#F8FAFC] ${spokenSizeClass}`}
              >
                {words.length > 0 && voiceSyncActive ? (
                  words.map((word, idx) => (
                    <React.Fragment key={idx}>
                      <span
                        className={
                          idx < matchedWordCount
                            ? 'text-[#34D399] opacity-55 transition-colors'
                            : idx === matchedWordCount
                              ? 'text-[#F28C28] underline decoration-2 underline-offset-4'
                              : 'text-[#F8FAFC]'
                        }
                      >
                        {word}
                      </span>
                      {idx < words.length - 1 ? ' ' : ''}
                    </React.Fragment>
                  ))
                ) : (
                  currentBeat.spokenScript ||
                  currentBeat.voiceover ||
                  currentBeat.actionAndLighting ||
                  currentBeat.visualCue ||
                  '(Visual shot — follow camera framing and action cues below.)'
                )}
              </p>

              {/* Beat Pace Progress Bar */}
              <div className="h-1.5 w-full bg-[#0D1418] rounded-full overflow-hidden">
                <div
                  className="h-full bg-[#2BB3C0] transition-all duration-150"
                  style={{ width: `${pacePercent}%` }}
                />
              </div>

              {(currentBeat.visualCue ||
                currentBeat.cameraAndFraming ||
                currentBeat.actionAndLighting ||
                currentBeat.audioOrCutCue) && (
                <div className="bg-[#0D1418] border border-[#1E2E37] rounded-lg p-4 space-y-2">
                  <div className="text-[11px] font-mono uppercase tracking-wider text-[#2BB3C0]">
                    {isBlueprintMode
                      ? 'Camera Specs, Cut Trigger & Solo Creator Tip'
                      : currentBeat.cameraAndFraming
                        ? 'Camera Framing, Action & Cut Cue'
                        : 'Camera / Visual Cue for This Beat'}
                  </div>
                  {(currentBeat.cameraAndFraming || currentBeat.audioOrCutCue) && (
                    <div className="flex flex-wrap gap-2 text-[11px] font-mono">
                      {currentBeat.cameraAndFraming && (
                        <span className="px-2 py-0.5 rounded bg-white/[0.04] border border-white/[0.08] text-[#E4E4E7]">
                          Camera: {currentBeat.cameraAndFraming}
                        </span>
                      )}
                      {currentBeat.audioOrCutCue && (
                        <span className="px-2 py-0.5 rounded bg-[#D6A662]/10 border border-[#D6A662]/30 text-[#D6A662]">
                          Audio / Cut: {currentBeat.audioOrCutCue}
                        </span>
                      )}
                    </div>
                  )}
                  {(currentBeat.actionAndLighting || currentBeat.visualCue) && (
                    <p className="text-sm sm:text-base text-[#D7E2E7] leading-relaxed">
                      {currentBeat.actionAndLighting || currentBeat.visualCue}
                    </p>
                  )}
                </div>
              )}
            </div>
          ) : (
            <p className="text-sm text-[#8CA0AB] my-10">No timeline beats in this script yet.</p>
          )}
        </div>

        {/* Shoot-Day Right Rail: Director's Eye Camera + B-Roll Checklist */}
        {(showShotList || directorEyeOpen) && (
          <aside
            aria-label="Director Eye and shoot-day shot list"
            className="w-full lg:w-[390px] xl:w-[430px] border-t lg:border-t-0 lg:border-l border-[#1A2830] bg-[#090F13] p-4 sm:p-5 space-y-5 lg:overflow-y-auto shrink-0"
          >
            {/* Director's Eye Live Camera Check */}
            {directorEyeOpen && (
              <div
                data-testid="director-eye-panel"
                className="bg-[#0D1418] border border-[#2BB3C0]/45 rounded-lg p-3.5 space-y-3"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 text-[11px] font-mono uppercase tracking-wider text-[#2BB3C0]">
                    <Eye className="w-3.5 h-3.5" />
                    Director&apos;s Eye Live Check
                  </span>
                  <button
                    type="button"
                    onClick={() => setShowSafeZoneHud((prev) => !prev)}
                    className="text-[10px] font-mono text-[#8CA0AB] hover:text-white cursor-pointer"
                  >
                    {showSafeZoneHud ? 'Hide Reels HUD' : 'Show Reels HUD'}
                  </button>
                </div>

                <div className="relative aspect-[9/16] max-h-[300px] mx-auto w-full max-w-[180px] rounded-lg overflow-hidden bg-black border border-[#24353F]">
                  <video
                    ref={videoElRef}
                    autoPlay
                    muted
                    playsInline
                    className="w-full h-full object-cover scale-x-[-1]"
                  />
                  {!cameraReady && !cameraError && (
                    <div className="absolute inset-0 flex items-center justify-center text-[11px] font-mono text-[#7D939E]">
                      Starting camera...
                    </div>
                  )}
                  {cameraError && (
                    <div className="absolute inset-0 flex flex-col items-center justify-center p-3 text-center gap-1.5 bg-[#120D0E]">
                      <VideoOff className="w-5 h-5 text-[#F87171]" />
                      <span className="text-[11px] text-[#FCA5A5]">{cameraError}</span>
                    </div>
                  )}

                  {/* Instagram Reels Safe Zone HUD Overlay */}
                  {showSafeZoneHud && cameraReady && (
                    <div className="pointer-events-none absolute inset-0">
                      <div className="absolute inset-x-0 top-0 h-[13%] border-b border-dashed border-[#F28C28]/45 bg-black/20" />
                      <div className="absolute inset-x-0 bottom-0 h-[24%] border-t border-dashed border-[#F28C28]/45 bg-black/25" />
                      <div className="absolute right-0 top-[26%] bottom-[24%] w-[16%] border-l border-dashed border-[#2BB3C0]/45" />
                    </div>
                  )}
                </div>

                <button
                  type="button"
                  disabled={!cameraReady || isCheckingFrame}
                  onClick={() => void handleCheckMyFrame()}
                  data-testid="director-check-frame-btn"
                  className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold text-[#070B0E] bg-[#F28C28] hover:bg-[#FF9E3D] disabled:opacity-50 rounded-md cursor-pointer"
                >
                  {isCheckingFrame ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      Critiquing Framing &amp; Lighting...
                    </>
                  ) : (
                    <>
                      <Sparkles className="w-3.5 h-3.5" />
                      Check My Frame &amp; Speak Feedback
                    </>
                  )}
                </button>

                {frameFeedback && (
                  <div className="p-2.5 bg-[#090F13] border border-[#1E2E37] rounded text-xs space-y-1">
                    <div className="flex items-center justify-between font-mono text-[11px]">
                      <span className="text-[#34D399] font-semibold">{frameFeedback.verdict}</span>
                      <span className="text-[#F28C28]">{frameFeedback.score}/10</span>
                    </div>
                    <p className="text-[#E2EBEE] leading-snug">{frameFeedback.framingFix}</p>
                    <p className="text-[#9FB3BE] leading-snug">{frameFeedback.lightingFix}</p>
                  </div>
                )}
              </div>
            )}

            {/* Framing & Lighting Cue */}
            <div className="bg-[#0D1418] border border-[#1C2A32] rounded-lg p-4 space-y-1.5">
              <div className="flex items-center gap-1.5 text-[11px] font-mono uppercase tracking-wider text-[#F28C28]">
                <Camera className="w-3.5 h-3.5" aria-hidden="true" />
                Framing &amp; Lighting Setup
              </div>
              <p className="text-xs sm:text-sm text-[#D7E2E7] leading-relaxed">
                {script?.studioSetup?.framingAndLighting ||
                  normalizedBlueprint?.blueprintSummary?.colorAndMoodOverview ||
                  'Chest-up framing, key light 45° off-axis, warm practical lamp in background.'}
              </p>
            </div>

            {/* Tap-to-Check B-Roll Shot Checklist */}
            {showShotList && (
              <div className="space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <h3 className="text-xs font-mono uppercase tracking-wider text-[#2BB3C0] truncate">
                      {isBlueprintMode
                        ? `${blueprintOrderMode === 'setup-grouped' ? 'Setup Batches' : 'Scene Shot List'} (${checkedCount}/${checklist.length})`
                        : `B-Roll & Shot Checklist (${checkedCount}/${checklist.length})`}
                    </h3>
                    {retakeCount > 0 && (
                      <span
                        data-testid="filming-retake-count-badge"
                        className="px-1.5 py-0.5 rounded bg-[#2A1B0A] border border-[#F28C28]/50 text-[10px] font-mono font-semibold text-[#F7B267] shrink-0"
                      >
                        {retakeCount} Retake
                      </span>
                    )}
                  </div>
                  {(checkedCount > 0 || retakeCount > 0) && (
                    <button
                      type="button"
                      onClick={() => setCheckedMap({})}
                      className="text-[11px] text-[#7D939E] hover:text-[#F1F5F6] cursor-pointer shrink-0"
                    >
                      Reset
                    </button>
                  )}
                </div>

                {checklist.length === 0 ? (
                  <p className="text-xs text-[#7D939E]">
                    Add B-roll details or visual cues in the editor to build your shot list.
                  </p>
                ) : (
                  <ul className="space-y-2" data-testid="filming-shot-checklist">
                    {checklist.map((item: any, itemIdx: number) => {
                      const shotStatus: FilmingShotStatus = checkedMap[item.id] || 'todo';
                      const checked = shotStatus === 'done';
                      const needsRetake = shotStatus === 'retake';
                      return (
                        <li
                          key={item.id}
                          className={`flex items-start gap-2 p-3 rounded-md border transition-colors ${
                            checked
                              ? 'bg-[#0A1A16] border-[#34D399]/40 text-[#8CA0AB]'
                              : needsRetake
                                ? 'bg-[#1F150A] border-[#F28C28]/60 text-[#F8FAFC]'
                                : 'bg-[#0D1418] border-[#1E2E37] hover:border-[#2BB3C0] text-[#E2EBEE]'
                          }`}
                        >
                          <button
                            type="button"
                            onClick={() => {
                              setCheckedMap((prev) => ({
                                ...prev,
                                [item.id]: prev[item.id] === 'done' ? 'todo' : 'done',
                              }));
                              if (isBlueprintMode) {
                                setBeatIndex(itemIdx);
                                setBeatElapsedSec(0);
                              }
                            }}
                            aria-pressed={checked}
                            className="flex-1 min-w-0 text-left flex items-start gap-2.5 cursor-pointer"
                          >
                            {checked ? (
                              <CheckSquare
                                className="w-4 h-4 text-[#34D399] shrink-0 mt-0.5"
                                aria-hidden="true"
                              />
                            ) : (
                              <Square
                                className={`w-4 h-4 shrink-0 mt-0.5 ${
                                  needsRetake ? 'text-[#F28C28]' : 'text-[#6D828D]'
                                }`}
                                aria-hidden="true"
                              />
                            )}
                            {item.thumb && (
                              <img
                                src={item.thumb}
                                alt={item.beatLabel || 'Shot thumbnail'}
                                className="w-14 aspect-video rounded object-cover border border-[#24353F] shrink-0 mt-0.5"
                              />
                            )}
                            <div className="min-w-0 flex-1">
                              {item.beatLabel && (
                                <div className="text-[10px] font-mono uppercase tracking-wider text-[#7D939E]">
                                  {item.beatLabel}
                                </div>
                              )}
                              <div
                                className={`text-xs leading-relaxed ${
                                  checked ? 'line-through text-[#6D828D]' : 'text-[#E2EBEE]'
                                }`}
                              >
                                {item.label}
                              </div>
                              {item.voLine && (
                                <div className="mt-1 text-[11px] text-[#7DE3ED]">
                                  VO: “{item.voLine}”
                                </div>
                              )}
                            </div>
                          </button>

                          <button
                            type="button"
                            data-testid={`filming-shot-retake-btn-${item.id}`}
                            aria-pressed={needsRetake}
                            title={needsRetake ? 'Clear Retake flag' : 'Flag this shot for a Retake'}
                            onClick={() => {
                              setCheckedMap((prev) => ({
                                ...prev,
                                [item.id]: prev[item.id] === 'retake' ? 'todo' : 'retake',
                              }));
                            }}
                            className={`inline-flex items-center gap-1 px-2 py-1 rounded text-[10px] font-mono font-semibold border transition-colors cursor-pointer shrink-0 ${
                              needsRetake
                                ? 'bg-[#F28C28] text-[#070B0E] border-[#F28C28]'
                                : 'bg-[#090F13] text-[#8CA0AB] border-[#24353F] hover:border-[#F28C28] hover:text-[#F7B267]'
                            }`}
                          >
                            <RotateCcw className="w-3 h-3" aria-hidden="true" />
                            <span>{needsRetake ? 'Retake!' : 'Retake'}</span>
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>
            )}
          </aside>
        )}
      </div>

      {/* Pinned Thumb-Friendly Bottom Beat Navigation */}
      <footer className="shrink-0 border-t border-[#1A2830] bg-[#090F13] px-3 sm:px-6 py-3 pb-safe flex items-center justify-between gap-3">
        <button
          type="button"
          disabled={safeIndex <= 0}
          onClick={() => {
            setBeatElapsedSec(0);
            setBeatIndex((prev) => Math.max(0, prev - 1));
          }}
          className="flex-1 sm:flex-initial inline-flex items-center justify-center gap-2 min-h-[48px] px-4 sm:px-5 py-2.5 text-sm font-semibold text-[#E2EBEE] bg-[#0D1418] hover:bg-[#142028] border border-[#24353F] rounded-lg cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed whitespace-nowrap"
        >
          <ChevronLeft className="w-4 h-4" aria-hidden="true" />
          Previous Beat
        </button>

        <span className="hidden md:inline text-xs font-mono text-[#6D828D]">
          Arrow keys step · Say &ldquo;Next beat&rdquo;, &ldquo;Take two&rdquo;, or &ldquo;Check my frame&rdquo;
        </span>

        {script && safeIndex >= beats.length - 1 ? (
          <button
            type="button"
            data-testid="filming-footer-mark-shot-btn"
            onClick={() => {
              onMarkShot(script);
              emitEcosystemEvent('scripts:updated', {
                source: 'filming-mode',
                scriptId: script.id,
              });
              emitEcosystemEvent('timeline:updated', {
                source: 'filming-mode',
                scriptId: script.id,
              });
              onClose();
            }}
            className="flex-1 sm:flex-initial inline-flex items-center justify-center gap-2 min-h-[48px] px-4 sm:px-5 py-2.5 text-sm font-semibold text-[#070B0E] bg-[#34D399] hover:bg-[#4ADE80] rounded-lg cursor-pointer whitespace-nowrap"
          >
            <Check className="w-4 h-4" aria-hidden="true" />
            {alreadyShot ? 'Done · Marked Shot ✓' : 'Done Filming → Move to Shot'}
          </button>
        ) : (
          <button
            type="button"
            disabled={safeIndex >= beats.length - 1}
            onClick={() => {
              setBeatElapsedSec(0);
              setBeatIndex((prev) => Math.min(beats.length - 1, prev + 1));
            }}
            className="flex-1 sm:flex-initial inline-flex items-center justify-center gap-2 min-h-[48px] px-4 sm:px-5 py-2.5 text-sm font-semibold text-[#070B0E] bg-[#F28C28] hover:bg-[#FF9E3D] rounded-lg cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed whitespace-nowrap"
          >
            Next Beat
            <ChevronRight className="w-4 h-4" aria-hidden="true" />
          </button>
        )}
      </footer>
    </div>
    </OverlayPortal>
  );
};
