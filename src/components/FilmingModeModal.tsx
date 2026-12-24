import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLanguage, useRequireNamespace } from '../i18n/LanguageContext';
import {
  AlignLeft,
  Camera,
  Check,
  CheckSquare,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Eye,
  FlipHorizontal2,
  ListChecks,
  Loader2,
  Mic,
  MicOff,
  Pause,
  Play,
  RotateCcw,
  SlidersHorizontal,
  Sparkles,
  Square,
  Star,
  Sun,
  Timer,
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
import {
  COUNTDOWN_PRESETS,
  WPM_PRESETS,
  type BeatTakeMap,
  type TeleprompterFontSize,
  type TeleprompterPreferences,
  computeBeatTargetSeconds,
  computeScrollSpeedPxPerSec,
  computeSessionReadinessSummary,
  formatDurationClock,
  incrementBeatTake,
  markBeatNailed,
  parseSpokenDeliveryTokens,
  readBeatTakeMap,
  readTeleprompterPreferences,
  writeBeatTakeMap,
  writeTeleprompterPreferences,
} from '../utils/filmingTeleprompterModel';
import { buildTeleprompterCueLines } from '../utils/scriptLineFormatter';

interface FilmingModeModalProps {
  script: ScriptBlueprint | null;
  visualBlueprint?: VideoAnalysisResult | null;
  initialOrderMode?: 'chronological' | 'setup-grouped';
  seriesModeEnabled?: boolean;
  onClose: () => void;
  onMarkShot: (script: ScriptBlueprint) => void;
}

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
  useRequireNamespace('studio');
  const { t, locale } = useLanguage();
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
  const [prefs, setPrefs] = useState<TeleprompterPreferences>(() => readTeleprompterPreferences());
  const [controlsOpen, setControlsOpen] = useState(false);
  const [cueExpandedMobile, setCueExpandedMobile] = useState(false);

  const [showShotList, setShowShotList] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth >= 1024 : true
  );
  const [autoPaceRunning, setAutoPaceRunning] = useState(false);
  const [countdownRemaining, setCountdownRemaining] = useState<number | null>(null);
  const [beatElapsedSec, setBeatElapsedSec] = useState(0);
  const [checkedMap, setCheckedMap] = useState<Record<string, FilmingShotStatus>>({});
  const [takeMap, setTakeMap] = useState<BeatTakeMap>({});
  const [confirmingCompleteFilming, setConfirmingCompleteFilming] = useState(false);
  const [wakeLockActive, setWakeLockActive] = useState(false);
  const [actionToast, setActionToast] = useState<string | null>(null);

  // Voice-Tracked Teleprompter state
  const [voiceSyncActive, setVoiceSyncActive] = useState(false);
  const [matchedWordCount, setMatchedWordCount] = useState(0);
  const [voiceStatusMsg, setVoiceStatusMsg] = useState<string | null>(null);
  const [lastVoiceCmd, setLastVoiceCmd] = useState<string | null>(null);
  const [activeScrollLineIdx, setActiveScrollLineIdx] = useState(0);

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
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  const updatePrefs = useCallback(
    (patch: Partial<TeleprompterPreferences>) => {
      setPrefs((prev) => writeTeleprompterPreferences({ ...prev, ...patch }));
    },
    []
  );

  const flashToast = useCallback((msg: string) => {
    setActionToast(msg);
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setActionToast(null), 2200);
  }, []);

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
  const nextBeat = beats[safeIndex + 1] ?? null;
  const currentBlueprintScene = isBlueprintMode
    ? orderedBlueprintScenes[safeIndex] ?? null
    : null;

  const currentSpokenText =
    currentBeat?.spokenScript ||
    currentBeat?.voiceover ||
    currentBeat?.actionAndLighting ||
    currentBeat?.visualCue ||
    '';

  const currentBeatDuration = useMemo(() => {
    if (currentBlueprintScene) return Math.max(1, currentBlueprintScene.durationSec);
    if (!currentBeat) return 6;
    return computeBeatTargetSeconds(
      currentBeat.spokenScript || currentBeat.voiceover || '',
      currentBeat.timeSegment,
      prefs.wpm
    );
  }, [currentBlueprintScene, currentBeat, prefs.wpm]);

  const sessionReadiness = useMemo(
    () => computeSessionReadinessSummary(beats, takeMap, prefs.wpm),
    [beats, takeMap, prefs.wpm]
  );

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
    setCountdownRemaining(null);
    setBeatElapsedSec(0);
    setMatchedWordCount(0);
    setFrameFeedback(null);
    setConfirmingCompleteFilming(false);
    setCheckedMap(loadCheckedIds(activeSessionKey));
    setTakeMap(readBeatTakeMap(activeSessionKey));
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

  useEffect(() => {
    if (!activeSessionKey) return;
    writeBeatTakeMap(activeSessionKey, takeMap);
  }, [activeSessionKey, takeMap]);

  // 3-2-1 Hands-Free Countdown timer
  useEffect(() => {
    if (countdownRemaining === null) return;
    if (countdownRemaining <= 0) {
      setCountdownRemaining(null);
      setAutoPaceRunning(true);
      return;
    }
    const timer = window.setTimeout(() => {
      setCountdownRemaining((prev) => (prev === null ? null : prev - 1));
    }, 850);
    return () => window.clearTimeout(timer);
  }, [countdownRemaining]);

  const startTakeWithCountdown = useCallback(
    (forceCountdown = false) => {
      const secs = prefs.countdownSec;
      if (secs > 0 || forceCountdown) {
        setAutoPaceRunning(false);
        setCountdownRemaining(secs > 0 ? secs : 3);
      } else {
        setCountdownRemaining(null);
        setAutoPaceRunning(true);
      }
    },
    [prefs.countdownSec]
  );

  const handleTogglePlayPause = useCallback(() => {
    if (countdownRemaining !== null) {
      setCountdownRemaining(null);
      setAutoPaceRunning(false);
      return;
    }
    if (autoPaceRunning) {
      setAutoPaceRunning(false);
      return;
    }
    if (prefs.readMode === 'beat-cards' && beatElapsedSec >= currentBeatDuration) {
      setBeatElapsedSec(0);
    }
    startTakeWithCountdown(false);
  }, [
    autoPaceRunning,
    beatElapsedSec,
    countdownRemaining,
    currentBeatDuration,
    prefs.readMode,
    startTakeWithCountdown,
  ]);

  const handleRetakeCurrentBeat = useCallback(() => {
    if (!currentBeat) return;
    const nextMap = incrementBeatTake(takeMap, currentBeat.id);
    const takeNum = nextMap[currentBeat.id]?.takesCount ?? 2;
    setTakeMap(nextMap);
    setBeatElapsedSec(0);
    setMatchedWordCount(0);
    if (prefs.readMode === 'continuous-scroll' && scrollContainerRef.current) {
      scrollContainerRef.current.scrollTo({ top: 0, behavior: 'smooth' });
    }
    flashToast(`Take #${takeNum} queued — eyes on lens`);
    startTakeWithCountdown(true);
  }, [currentBeat, flashToast, prefs.readMode, startTakeWithCountdown, takeMap]);

  const handleNailBeatAndNext = useCallback(() => {
    if (!currentBeat) return;
    const nextMap = markBeatNailed(takeMap, currentBeat.id, true);
    setTakeMap(nextMap);
    setAutoPaceRunning(false);
    setCountdownRemaining(null);
    setBeatElapsedSec(0);
    if (safeIndex < beats.length - 1) {
      setBeatIndex((idx) => Math.min(beats.length - 1, idx + 1));
      flashToast(`Beat ${safeIndex + 1} nailed ★`);
    } else {
      flashToast('All beats nailed ★ Ready to mark Shot');
    }
  }, [beats.length, currentBeat, flashToast, safeIndex, takeMap]);

  // Auto-pace beat timer (Beat-by-Beat mode)
  useEffect(() => {
    if (!activeSessionKey || !autoPaceRunning || prefs.readMode !== 'beat-cards' || !currentBeat) {
      return;
    }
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
  }, [
    activeSessionKey,
    autoPaceRunning,
    prefs.readMode,
    currentBeat,
    currentBeatDuration,
    safeIndex,
    beats.length,
  ]);

  // Continuous Auto-Scroll Teleprompter requestAnimationFrame engine
  useEffect(() => {
    if (!activeSessionKey || !autoPaceRunning || prefs.readMode !== 'continuous-scroll') {
      return;
    }
    const el = scrollContainerRef.current;
    if (!el) return;

    const pxPerSec = computeScrollSpeedPxPerSec(prefs.wpm, prefs.fontSize);
    let rafId = 0;
    let lastTs = performance.now();

    const tick = (now: number) => {
      const dtSec = Math.min(0.1, (now - lastTs) / 1000);
      lastTs = now;
      const maxScroll = Math.max(0, el.scrollHeight - el.clientHeight);
      if (el.scrollTop >= maxScroll - 1) {
        setAutoPaceRunning(false);
        return;
      }
      el.scrollTop = Math.min(maxScroll, el.scrollTop + pxPerSec * dtSec);
      rafId = window.requestAnimationFrame(tick);
    };

    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, [activeSessionKey, autoPaceRunning, prefs.readMode, prefs.wpm, prefs.fontSize]);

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
      .getUserMedia({
        video: { facingMode: 'user', width: { ideal: 1080 }, height: { ideal: 1920 } },
        audio: false,
      })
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
    rec.lang = locale || 'en-US';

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
      if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
      if (ttsAudioRef.current) {
        ttsAudioRef.current.pause();
        ttsAudioRef.current = null;
      }
      if (camStreamRef.current) {
        camStreamRef.current.getTracks().forEach((t) => t.stop());
      }
    };
  }, []);

  // Keyboard shortcuts (Space = Start/Pause, R = Retake 3s, Arrows = Beat step, Esc = Close)
  useEffect(() => {
    if (!activeSessionKey) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (e.key === 'Escape') {
        e.preventDefault();
        if (countdownRemaining !== null) {
          setCountdownRemaining(null);
          return;
        }
        onClose();
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        setBeatElapsedSec(0);
        setBeatIndex((prev) => Math.min(beats.length - 1, prev + 1));
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        setBeatElapsedSec(0);
        setBeatIndex((prev) => Math.max(0, prev - 1));
      } else if (e.key === ' ' && tag !== 'BUTTON' && tag !== 'INPUT') {
        e.preventDefault();
        handleTogglePlayPause();
      } else if ((e.key === 'r' || e.key === 'R') && tag !== 'INPUT' && tag !== 'TEXTAREA') {
        e.preventDefault();
        handleRetakeCurrentBeat();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    activeSessionKey,
    beats.length,
    countdownRemaining,
    handleRetakeCurrentBeat,
    handleTogglePlayPause,
    onClose,
  ]);

  if (!script && !normalizedBlueprint) return null;

  const modalTitle = script
    ? script.title || 'Untitled Script'
    : normalizedBlueprint?.fileName || 'Visual Blueprint Shoot';
  const checkedCount = checklist.filter((item) => checkedMap[item.id] === 'done').length;
  const retakeCount = checklist.filter((item) => checkedMap[item.id] === 'retake').length;
  const stage = script ? getScriptStage(script) : 'scripted';
  const alreadyShot = script ? stage === 'shot' || stage === 'edited' || stage === 'posted' : false;
  const currentTakeRecord = currentBeat ? takeMap[currentBeat.id] : undefined;
  const currentTakeNum = Math.max(1, currentTakeRecord?.takesCount ?? 1);
  const currentBeatNailed = Boolean(currentTakeRecord?.nailed);

  const spokenSizeClass =
    prefs.fontSize === 'xl'
      ? 'text-[28px] sm:text-5xl leading-[1.24]'
      : prefs.fontSize === 'lg'
        ? 'text-[23px] sm:text-4xl leading-[1.3]'
        : 'text-[19px] sm:text-2xl leading-[1.4]';

  const words = (currentBeat?.spokenScript || '').trim().split(/\s+/).filter(Boolean);
  const pacePercent =
    voiceSyncActive && words.length > 0
      ? Math.min(100, Math.round((matchedWordCount / words.length) * 100))
      : Math.min(100, Math.round((beatElapsedSec / Math.max(1, currentBeatDuration)) * 100));

  const renderStyledSpokenLine = (text: string) => {
    const tokens = parseSpokenDeliveryTokens(text);
    if (tokens.length === 0) {
      return (
        <span className="text-[#8D99A6]">
          {t('studio:filmingMode.visualShotFollowCameraFramingAnd')}
        </span>
      );
    }
    return tokens.map((tok, i) => {
      if (tok.kind === 'cue') {
        return (
          <span
            key={i}
            className="inline-flex items-center align-middle mx-1 px-2 py-0.5 rounded-md bg-[#38bdf8]/18 border border-[#38bdf8]/45 font-mono text-[11px] sm:text-xs font-bold uppercase tracking-[0.07em] text-[#7dd3fc]"
          >
            {tok.value}
          </span>
        );
      }
      if (tok.kind === 'emphasis') {
        return (
          <strong key={i} className="text-[#7dd3fc] font-bold underline decoration-[#38bdf8]/45 underline-offset-4">
            {tok.value}
          </strong>
        );
      }
      return <React.Fragment key={i}>{tok.value}</React.Fragment>;
    });
  };

  const handleCompleteFilmingClick = () => {
    if (!script) return;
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
  };

  const renderRightRailContent = () => (
    <div className="space-y-4">
      {/* Director's Eye Live Camera Check */}
      {directorEyeOpen && (
        <div
          data-testid="director-eye-panel"
          className="bg-[#0E1218] border border-[#38bdf8]/40 rounded-xl p-3.5 space-y-3"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-[11px] font-mono uppercase tracking-wider text-[#7dd3fc]">
              <Eye className="w-3.5 h-3.5" />
              {t('studio:filmingMode.directorSEyeLiveCheck')}
            </span>
            <button
              type="button"
              onClick={() => setShowSafeZoneHud((prev) => !prev)}
              className="text-[10.5px] font-mono text-[#8D99A6] hover:text-[#F8FAFC] cursor-pointer"
            >
              {showSafeZoneHud ? t('studio:auto.hideReelsHud') : t('studio:auto.showReelsHud')}
            </button>
          </div>

          <div className="relative aspect-[9/16] max-h-[280px] mx-auto w-full max-w-[168px] rounded-xl overflow-hidden bg-black border border-white/[0.12]">
            <video
              ref={videoElRef}
              autoPlay
              muted
              playsInline
              className="w-full h-full object-cover scale-x-[-1]"
            />
            {!cameraReady && !cameraError && (
              <div className="absolute inset-0 flex items-center justify-center text-[11px] font-mono text-[#8D99A6]">
                {t('studio:filmingMode.startingCamera')}
              </div>
            )}
            {cameraError && (
              <div className="absolute inset-0 flex flex-col items-center justify-center p-3 text-center gap-1.5 bg-[#120D0E]">
                <VideoOff className="w-5 h-5 text-red-400" />
                <span className="text-[11px] text-red-300">{cameraError}</span>
              </div>
            )}

            {/* Instagram Reels Safe Zone HUD Overlay */}
            {showSafeZoneHud && cameraReady && (
              <div className="pointer-events-none absolute inset-0">
                <div className="absolute inset-x-0 top-0 h-[13%] border-b border-dashed border-[#38bdf8]/50 bg-black/20" />
                <div className="absolute inset-x-0 bottom-0 h-[24%] border-t border-dashed border-[#38bdf8]/50 bg-black/25" />
                <div className="absolute right-0 top-[26%] bottom-[24%] w-[16%] border-l border-dashed border-emerald-400/45" />
              </div>
            )}
          </div>

          <button
            type="button"
            disabled={!cameraReady || isCheckingFrame}
            onClick={() => void handleCheckMyFrame()}
            data-testid="director-check-frame-btn"
            className="w-full inline-flex items-center justify-center gap-1.5 min-h-[40px] px-3 py-2 text-xs font-semibold text-[#0B0D10] bg-[#38bdf8] hover:bg-[#7dd3fc] disabled:opacity-50 rounded-xl cursor-pointer"
          >
            {isCheckingFrame ? (
              <>
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                {t('studio:filmingMode.critiquingFramingLighting')}
              </>
            ) : (
              <>
                <Sparkles className="w-3.5 h-3.5" />
                {t('studio:filmingMode.checkMyFrameSpeakFeedback')}
              </>
            )}
          </button>

          {frameFeedback && (
            <div className="p-2.5 bg-[#090B0E] border border-white/[0.08] rounded-lg text-xs space-y-1">
              <div className="flex items-center justify-between font-mono text-[11px]">
                <span className="text-emerald-400 font-semibold">{frameFeedback.verdict}</span>
                <span className="text-[#7dd3fc]">{frameFeedback.score}/10</span>
              </div>
              <p className="text-[#E2EBEE] leading-snug">{frameFeedback.framingFix}</p>
              <p className="text-[#8D99A6] leading-snug">{frameFeedback.lightingFix}</p>
            </div>
          )}
        </div>
      )}

      {/* Framing & Lighting Cue */}
      <div className="bg-[#0E1218] border border-white/[0.08] rounded-xl p-3.5 space-y-1.5">
        <div className="flex items-center gap-1.5 text-[11px] font-mono uppercase tracking-wider text-[#7dd3fc]">
          <Camera className="w-3.5 h-3.5" aria-hidden="true" />
          {t('studio:filmingMode.framingLightingSetup')}
        </div>
        <p className="text-xs sm:text-[13px] text-[#CBD5E1] leading-relaxed">
          {script?.studioSetup?.framingAndLighting ||
            normalizedBlueprint?.blueprintSummary?.colorAndMoodOverview ||
            t('studio:auto.chestUpFramingKeyLight')}
        </p>
      </div>

      {/* Tap-to-Check B-Roll Shot Checklist */}
      {showShotList && (
        <div className="space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <h3 className="text-[11px] font-mono uppercase tracking-wider text-[#7dd3fc] truncate">
                {isBlueprintMode
                  ? `${blueprintOrderMode === 'setup-grouped' ? 'Setup Batches' : 'Scene Shot List'} (${checkedCount}/${checklist.length})`
                  : t('studio:auto.shotChecklist', { v1: checkedCount, v2: checklist.length })}
              </h3>
              {retakeCount > 0 && (
                <span
                  data-testid="filming-retake-count-badge"
                  className="px-1.5 py-0.5 rounded bg-[#38bdf8]/18 border border-[#38bdf8]/45 text-[10px] font-mono font-semibold text-[#7dd3fc] shrink-0"
                >
                  {retakeCount}{' '}{t('studio:filmingMode.retake')}
                </span>
              )}
            </div>
            {(checkedCount > 0 || retakeCount > 0) && (
              <button
                type="button"
                onClick={() => setCheckedMap({})}
                className="text-[11px] text-[#8D99A6] hover:text-[#F8FAFC] cursor-pointer shrink-0"
              >
                {t('studio:filmingMode.reset')}
              </button>
            )}
          </div>

          {checklist.length === 0 ? (
            <p className="text-xs text-[#8D99A6]">
              {t('studio:filmingMode.addBRollDetailsOrVisual')}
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
                    className={`flex items-start gap-2 p-3 rounded-xl border transition-colors ${
                      checked
                        ? 'bg-emerald-500/[0.08] border-emerald-500/35 text-[#8D99A6]'
                        : needsRetake
                          ? 'bg-[#38bdf8]/[0.1] border-[#38bdf8]/55 text-[#F8FAFC]'
                          : 'bg-[#0E1218] border-white/[0.08] hover:border-[#38bdf8]/45 text-[#E2EBEE]'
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
                          className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5"
                          aria-hidden="true"
                        />
                      ) : (
                        <Square
                          className={`w-4 h-4 shrink-0 mt-0.5 ${
                            needsRetake ? 'text-[#38bdf8]' : 'text-[#64748B]'
                          }`}
                          aria-hidden="true"
                        />
                      )}
                      {item.thumb && (
                        <img
                          src={item.thumb}
                          alt={item.beatLabel || t('studio:auto.shotThumbnail')}
                          className="w-14 aspect-video rounded object-cover border border-white/[0.12] shrink-0 mt-0.5"
                        />
                      )}
                      <div className="min-w-0 flex-1">
                        {item.beatLabel && (
                          <div className="text-[10px] font-mono uppercase tracking-wider text-[#8D99A6]">
                            {item.beatLabel}
                          </div>
                        )}
                        <div
                          className={`text-xs leading-relaxed ${
                            checked ? 'line-through text-[#64748B]' : 'text-[#F1F5F9]'
                          }`}
                        >
                          {item.label}
                        </div>
                        {item.voLine && (
                          <div className="mt-1 text-[11px] text-[#7dd3fc]">
                            {t('studio:filmingMode.vo')}{item.voLine}”
                          </div>
                        )}
                      </div>
                    </button>

                    <button
                      type="button"
                      data-testid={`filming-shot-retake-btn-${item.id}`}
                      aria-pressed={needsRetake}
                      title={needsRetake ? t('studio:auto.clearRetakeFlag') : t('studio:auto.flagThisShotForA')}
                      onClick={() => {
                        setCheckedMap((prev) => ({
                          ...prev,
                          [item.id]: prev[item.id] === 'retake' ? 'todo' : 'retake',
                        }));
                      }}
                      className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[10px] font-mono font-semibold border transition-colors cursor-pointer shrink-0 ${
                        needsRetake
                          ? 'bg-[#38bdf8] text-[#0B0D10] border-[#38bdf8]'
                          : 'bg-[#090B0E] text-[#8D99A6] border-white/[0.1] hover:border-[#38bdf8] hover:text-[#7dd3fc]'
                      }`}
                    >
                      <RotateCcw className="w-3 h-3" aria-hidden="true" />
                      <span>{needsRetake ? t('studio:auto.retake') : t('studio:filmingMode.retake')}</span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}
    </div>
  );

  return (
    <OverlayPortal
      tier="MODAL_DIALOG"
      overlayId="filming-mode-modal"
      onForceClose={onClose}
      lockScroll
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={t('studio:auto.shootDayFilmingMode', { v1: modalTitle })}
        data-testid="filming-mode-modal"
        className={`fixed inset-0 h-[100dvh] ${LAYER_CLASS.MODAL_DIALOG} bg-[#06080B] text-[#F8FAFC] flex flex-col overflow-hidden`}
      >
        {/* 1. Ultra-Slim Lens-Friendly Top Header (Single Compact Row on Mobile Portrait) */}
        <header className="border-b border-white/[0.08] bg-[#0B0E13] px-3 sm:px-5 pt-safe-header pb-2.5 flex flex-wrap items-center justify-between gap-2 shrink-0 min-w-0">
          <div className="flex items-center gap-2 min-w-0 flex-1">
            <button
              type="button"
              onClick={onClose}
              aria-label={t('studio:filmingMode.exitFilmingMode')}
              className="inline-flex items-center justify-center gap-1 min-h-[38px] px-2.5 sm:px-3 text-xs font-medium text-[#CBD5E1] bg-[#131820] hover:bg-[#1B222D] border border-white/[0.1] rounded-xl cursor-pointer whitespace-nowrap shrink-0"
            >
              <X className="w-3.5 h-3.5" aria-hidden="true" />
              <span className="hidden sm:inline">{t('studio:filmingMode.exit')}</span>
            </button>

            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-1.5 text-[10.5px] font-mono tabular-nums text-[#7dd3fc] truncate">
                <span className="truncate font-semibold">
                  {isBlueprintMode ? 'SHOT' : 'BEAT'} {safeIndex + 1}/{Math.max(1, beats.length)}
                  {' · '}
                  {formatDurationClock(sessionReadiness.estimatedTotalSeconds)}
                  {script && seriesModeEnabled
                    ? ` · DAY ${script.dayNumber}/${script.seriesTotal}`
                    : ''}
                </span>
                {sessionReadiness.nailedBeats > 0 && (
                  <span className="hidden sm:inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-emerald-500/15 border border-emerald-500/35 text-[9.5px] text-emerald-300 shrink-0">
                    <Star className="w-2.5 h-2.5 fill-current" />
                    {sessionReadiness.nailedBeats}/{sessionReadiness.totalBeats}{' '}{t('studio:filmingMode.nailed')}
                  </span>
                )}
                {wakeLockActive && (
                  <span
                    data-testid="filming-wake-lock-badge"
                    title={t('studio:filmingMode.screenWakeLockActiveDisplayStays')}
                    className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-emerald-500/12 border border-emerald-500/30 text-[9.5px] text-emerald-300 shrink-0"
                  >
                    <Sun className="w-2.5 h-2.5" aria-hidden="true" />
                    <span className="hidden sm:inline">{t('studio:filmingMode.awake')}</span>
                  </span>
                )}
              </div>
              <h2 className="text-[13.5px] sm:text-[15px] font-semibold text-[#F8FAFC] truncate leading-tight">
                {modalTitle}
              </h2>
            </div>
          </div>

          {/* Right Compact Controls */}
          <div className="flex items-center gap-1.5 shrink-0">
            {/* Teleprompter Pro Controls Toggle */}
            <button
              type="button"
              data-testid="filming-controls-toggle-btn"
              aria-expanded={controlsOpen}
              onClick={() => setControlsOpen((prev) => !prev)}
              className={`inline-flex items-center gap-1.5 min-h-[38px] px-2.5 sm:px-3 text-xs font-medium rounded-xl border transition-colors cursor-pointer whitespace-nowrap ${
                controlsOpen
                  ? 'bg-[#38bdf8]/18 text-[#7dd3fc] border-[#38bdf8]/50'
                  : 'bg-[#131820] text-[#CBD5E1] border-white/[0.1] hover:border-[#38bdf8]/45'
              }`}
              title={t('studio:filmingMode.teleprompterSpeedFontSizeEyeLine')}
            >
              <SlidersHorizontal className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span className="hidden md:inline font-mono text-[11px]">{prefs.wpm}{' '}{t('studio:filmingMode.wpm')}</span>
            </button>

            {/* Voice Track (Desktop inline; also accessible in Controls drawer on mobile) */}
            <button
              type="button"
              data-testid="filming-voice-track-btn"
              aria-pressed={voiceSyncActive}
              onClick={() => setVoiceSyncActive((prev) => !prev)}
              className={`hidden md:inline-flex items-center gap-1.5 min-h-[38px] px-3 text-xs font-semibold rounded-xl border transition-colors cursor-pointer whitespace-nowrap ${
                voiceSyncActive
                  ? 'bg-emerald-500 text-[#070B0E] border-emerald-400'
                  : 'bg-[#131820] text-[#CBD5E1] border-white/[0.1] hover:border-emerald-400/50'
              }`}
            >
              {voiceSyncActive ? (
                <Mic className="w-3.5 h-3.5 animate-pulse" aria-hidden="true" />
              ) : (
                <MicOff className="w-3.5 h-3.5" aria-hidden="true" />
              )}
              <span>{voiceSyncActive ? t('studio:auto.voiceOn') : t('studio:playbook.filters.voice')}</span>
            </button>

            {/* Director Eye Camera */}
            <button
              type="button"
              data-testid="filming-director-eye-btn"
              aria-pressed={directorEyeOpen}
              onClick={() => setDirectorEyeOpen((prev) => !prev)}
              title={t('studio:filmingMode.directorEyeLiveFramingCheck')}
              className={`inline-flex items-center gap-1 min-h-[38px] px-2.5 sm:px-3 text-xs font-medium rounded-xl border transition-colors cursor-pointer whitespace-nowrap ${
                directorEyeOpen
                  ? 'bg-[#38bdf8] text-[#0B0D10] border-[#38bdf8] font-semibold'
                  : 'bg-[#131820] text-[#CBD5E1] border-white/[0.1] hover:border-[#38bdf8]/45'
              }`}
            >
              <Eye className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span className="hidden lg:inline">{t('studio:filmingMode.camera')}</span>
            </button>

            {/* Shots Checklist Drawer Toggle */}
            <button
              type="button"
              data-testid="filming-shots-counter-btn"
              onClick={() => setShowShotList((prev) => !prev)}
              aria-expanded={showShotList}
              className={`inline-flex items-center gap-1 min-h-[38px] px-2.5 sm:px-3 text-xs font-medium rounded-xl border transition-colors cursor-pointer whitespace-nowrap ${
                showShotList
                  ? 'bg-[#38bdf8]/16 text-[#7dd3fc] border-[#38bdf8]/45'
                  : 'bg-[#131820] text-[#CBD5E1] border-white/[0.1]'
              }`}
            >
              <ListChecks className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span className="font-mono text-[11px] tabular-nums">
                {checkedCount}/{checklist.length}
              </span>
            </button>

            {/* Complete Filming / Mark Shot */}
            {script ? (
              <button
                type="button"
                data-testid="filming-complete-mark-shot-btn"
                onClick={handleCompleteFilmingClick}
                className="inline-flex items-center gap-1 min-h-[38px] px-2.5 sm:px-3.5 text-xs font-semibold text-[#0B0D10] bg-[#38bdf8] hover:bg-[#7dd3fc] rounded-xl transition-colors cursor-pointer whitespace-nowrap"
              >
                <Check className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                <span className="sm:hidden">{t('studio:filmingMode.done')}</span>
                <span className="hidden sm:inline">
                  {alreadyShot ? t('studio:auto.shot') : t('studio:auto.completeFilming')}
                </span>
              </button>
            ) : (
              <div
                role="group"
                aria-label={t('studio:filmingMode.blueprintShootSequence')}
                className="hidden sm:inline-flex items-center bg-[#090B0E] border border-white/[0.1] rounded-xl p-0.5"
              >
                <button
                  type="button"
                  data-testid="filming-blueprint-order-chronological"
                  onClick={() => {
                    setBlueprintOrderMode('chronological');
                    setBeatIndex(0);
                  }}
                  className={`px-2 py-1 text-[11px] font-medium rounded-lg cursor-pointer whitespace-nowrap ${
                    blueprintOrderMode === 'chronological'
                      ? 'bg-[#38bdf8] text-[#0B0D10] font-bold'
                      : 'text-[#8D99A6] hover:text-white'
                  }`}
                >
                  {t('studio:filmingMode.editOrder')}
                </button>
                <button
                  type="button"
                  data-testid="filming-blueprint-order-setup"
                  onClick={() => {
                    setBlueprintOrderMode('setup-grouped');
                    setBeatIndex(0);
                  }}
                  className={`px-2 py-1 text-[11px] font-medium rounded-lg cursor-pointer whitespace-nowrap ${
                    blueprintOrderMode === 'setup-grouped'
                      ? 'bg-emerald-500 text-[#0B0D10] font-bold'
                      : 'text-[#8D99A6] hover:text-white'
                  }`}
                >
                  {t('studio:filmingMode.groupSetups')}
                </button>
              </div>
            )}
          </div>
        </header>

        {/* 2. Collapsible Pro Teleprompter Settings Drawer (WPM, Size, Eye-Line, Countdown, Mirror, Read Mode) */}
        {controlsOpen && (
          <div
            data-testid="filming-controls-drawer"
            className="border-b border-white/[0.08] bg-[#0E1218] px-3 sm:px-6 py-3 shrink-0"
          >
            <div className="max-w-5xl mx-auto flex flex-wrap items-center gap-x-4 gap-y-2.5 text-xs">
              {/* Read Mode: Beat Cards vs Continuous Scroll */}
              <div className="flex items-center gap-1.5">
                <span className="text-[10.5px] font-mono uppercase text-[#8D99A6]">{t('studio:filmingMode.mode')}</span>
                <div className="inline-flex rounded-lg bg-[#07090C] border border-white/[0.09] p-0.5">
                  <button
                    type="button"
                    data-testid="filming-mode-beat-cards"
                    onClick={() => {
                      setAutoPaceRunning(false);
                      updatePrefs({ readMode: 'beat-cards' });
                    }}
                    className={`px-2.5 py-1 rounded-md text-[11px] font-semibold cursor-pointer ${
                      prefs.readMode === 'beat-cards'
                        ? 'bg-[#38bdf8] text-[#0B0D10]'
                        : 'text-[#8D99A6] hover:text-[#F8FAFC]'
                    }`}
                  >
                    {t('studio:filmingMode.beatCards')}
                  </button>
                  <button
                    type="button"
                    data-testid="filming-mode-continuous-scroll"
                    onClick={() => {
                      setAutoPaceRunning(false);
                      updatePrefs({ readMode: 'continuous-scroll' });
                    }}
                    className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md text-[11px] font-semibold cursor-pointer ${
                      prefs.readMode === 'continuous-scroll'
                        ? 'bg-[#38bdf8] text-[#0B0D10]'
                        : 'text-[#8D99A6] hover:text-[#F8FAFC]'
                    }`}
                  >
                    <AlignLeft className="w-3 h-3" />
                    {t('studio:filmingMode.autoScroll')}
                  </button>
                </div>
              </div>

              {/* WPM Speed */}
              <div className="flex items-center gap-1.5">
                <span className="text-[10.5px] font-mono uppercase text-[#8D99A6]">{t('studio:filmingMode.pace')}</span>
                <div className="inline-flex rounded-lg bg-[#07090C] border border-white/[0.09] p-0.5">
                  {WPM_PRESETS.map((wpm) => (
                    <button
                      key={wpm}
                      type="button"
                      data-testid={`filming-wpm-${wpm}`}
                      onClick={() => updatePrefs({ wpm })}
                      className={`px-2 py-1 rounded-md font-mono text-[11px] font-semibold cursor-pointer ${
                        prefs.wpm === wpm
                          ? 'bg-[#38bdf8] text-[#0B0D10]'
                          : 'text-[#8D99A6] hover:text-[#F8FAFC]'
                      }`}
                    >
                      {wpm}
                    </button>
                  ))}
                </div>
              </div>

              {/* Font Scale */}
              <div className="flex items-center gap-1.5">
                <span className="text-[10.5px] font-mono uppercase text-[#8D99A6]">{t('studio:filmingMode.text')}</span>
                <div
                  className="inline-flex rounded-lg bg-[#07090C] border border-white/[0.09] p-0.5"
                  role="group"
                  aria-label={t('studio:filmingMode.teleprompterTextSize')}
                >
                  {(['md', 'lg', 'xl'] as TeleprompterFontSize[]).map((sz) => (
                    <button
                      key={sz}
                      type="button"
                      data-testid={`filming-size-${sz}`}
                      onClick={() => updatePrefs({ fontSize: sz })}
                      aria-pressed={prefs.fontSize === sz}
                      className={`px-2 py-1 rounded-md font-mono text-[11px] uppercase font-semibold cursor-pointer ${
                        prefs.fontSize === sz
                          ? 'bg-[#38bdf8] text-[#0B0D10]'
                          : 'text-[#8D99A6] hover:text-[#F8FAFC]'
                      }`}
                    >
                      {sz === 'md' ? 'M' : sz === 'lg' ? 'L' : 'XL'}
                    </button>
                  ))}
                </div>
              </div>

              {/* Eye-Line Anchor */}
              <div className="flex items-center gap-1.5">
                <span className="text-[10.5px] font-mono uppercase text-[#8D99A6]">{t('studio:filmingMode.eyeLine')}</span>
                <div className="inline-flex rounded-lg bg-[#07090C] border border-white/[0.09] p-0.5">
                  <button
                    type="button"
                    data-testid="filming-eyeline-lens-top"
                    onClick={() => updatePrefs({ eyeLine: 'lens-top' })}
                    className={`px-2 py-1 rounded-md text-[11px] font-semibold cursor-pointer ${
                      prefs.eyeLine === 'lens-top'
                        ? 'bg-[#38bdf8] text-[#0B0D10]'
                        : 'text-[#8D99A6] hover:text-[#F8FAFC]'
                    }`}
                  >
                    {t('studio:filmingMode.nearLens')}
                  </button>
                  <button
                    type="button"
                    data-testid="filming-eyeline-center"
                    onClick={() => updatePrefs({ eyeLine: 'center' })}
                    className={`px-2 py-1 rounded-md text-[11px] font-semibold cursor-pointer ${
                      prefs.eyeLine === 'center'
                        ? 'bg-[#38bdf8] text-[#0B0D10]'
                        : 'text-[#8D99A6] hover:text-[#F8FAFC]'
                    }`}
                  >
                    {t('studio:filmingMode.center')}
                  </button>
                </div>
              </div>

              {/* Countdown */}
              <div className="flex items-center gap-1.5">
                <Timer className="w-3.5 h-3.5 text-[#8D99A6]" aria-hidden="true" />
                <div className="inline-flex rounded-lg bg-[#07090C] border border-white/[0.09] p-0.5">
                  {COUNTDOWN_PRESETS.map((sec) => (
                    <button
                      key={sec}
                      type="button"
                      data-testid={`filming-countdown-${sec}`}
                      onClick={() => updatePrefs({ countdownSec: sec })}
                      className={`px-2 py-1 rounded-md font-mono text-[11px] font-semibold cursor-pointer ${
                        prefs.countdownSec === sec
                          ? 'bg-[#38bdf8] text-[#0B0D10]'
                          : 'text-[#8D99A6] hover:text-[#F8FAFC]'
                      }`}
                    >
                      {sec === 0 ? t('studio:auto.off') : `${sec}s`}
                    </button>
                  ))}
                </div>
              </div>

              {/* Mirror Glass Toggle */}
              <button
                type="button"
                data-testid="filming-mirror-toggle-btn"
                aria-pressed={prefs.mirrorHorizontal}
                onClick={() => updatePrefs({ mirrorHorizontal: !prefs.mirrorHorizontal })}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-[11px] font-semibold cursor-pointer ${
                  prefs.mirrorHorizontal
                    ? 'bg-[#38bdf8]/20 border-[#38bdf8]/60 text-[#7dd3fc]'
                    : 'bg-[#07090C] border-white/[0.1] text-[#8D99A6] hover:text-[#F8FAFC]'
                }`}
              >
                <FlipHorizontal2 className="w-3.5 h-3.5" aria-hidden="true" />
                <span>{t('studio:filmingMode.mirror')}{' '}{prefs.mirrorHorizontal ? 'ON' : t('studio:auto.off')}</span>
              </button>

              {/* Mobile Voice Track Toggle inside Controls */}
              <button
                type="button"
                onClick={() => setVoiceSyncActive((prev) => !prev)}
                className={`md:hidden inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-[11px] font-semibold cursor-pointer ${
                  voiceSyncActive
                    ? 'bg-emerald-500 text-[#070B0E] border-emerald-400'
                    : 'bg-[#07090C] border-white/[0.1] text-[#CBD5E1]'
                }`}
              >
                {voiceSyncActive ? <Mic className="w-3.5 h-3.5" /> : <MicOff className="w-3.5 h-3.5" />}
                <span>{voiceSyncActive ? t('studio:auto.voiceTrackOn') : t('studio:auto.voiceTrack')}</span>
              </button>
            </div>
          </div>
        )}

        {/* Confirm Unchecked Shots Bar */}
        {script &&
          confirmingCompleteFilming &&
          checklist.length > 0 &&
          checkedCount < checklist.length && (
            <div
              data-testid="filming-complete-confirm-bar"
              className="bg-[#191a1f] border-b border-[#38bdf8]/50 px-3.5 sm:px-6 py-2.5 flex flex-wrap items-center justify-between gap-2.5 shrink-0"
            >
              <span className="text-xs text-[#7dd3fc]">
                <strong className="text-[#7dd3fc]">
                  {checklist.length - checkedCount}{' '}{t('studio:filmingMode.of')}{' '}{checklist.length}{' '}{t('studio:filmingMode.shots')}
                </strong>{' '}
                {t('studio:filmingMode.areStillUnchecked')}{checkedCount}/{checklist.length}{t('studio:filmingMode.markAllCompletedAndMoveScript')}{' '}<strong>{t('studio:filmingMode.shot')}</strong>?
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
                  className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-[#0B0D10] bg-emerald-400 hover:bg-emerald-300 rounded-lg cursor-pointer"
                >
                  <Check className="w-3.5 h-3.5" aria-hidden="true" />
                  {t('studio:filmingMode.checkAllMarkShot')}
                </button>
                <button
                  type="button"
                  data-testid="filming-cancel-complete-btn"
                  onClick={() => setConfirmingCompleteFilming(false)}
                  className="px-2.5 py-1.5 text-xs font-medium text-[#CBD5E1] bg-[#131820] hover:bg-[#1B222D] border border-white/[0.1] rounded-lg cursor-pointer"
                >
                  {t('studio:filmingMode.keepFilming')}
                </button>
              </div>
            </div>
          )}

        {/* 3. Main Workspace Stage: Lens-First Teleprompter + Desktop Right Rail */}
        <div className="relative flex-1 min-h-0 flex flex-col lg:flex-row overflow-hidden">
          {/* 3-2-1 Hands-Free Action Countdown Overlay */}
          {countdownRemaining !== null && countdownRemaining > 0 && (
            <button
              type="button"
              data-testid="filming-countdown-overlay"
              onClick={() => {
                setCountdownRemaining(null);
                setAutoPaceRunning(true);
              }}
              aria-label={t('studio:filmingMode.skipCountdownAndStartImmediately')}
              className="absolute inset-0 z-30 bg-[#06080B]/92 backdrop-blur-sm flex flex-col items-center justify-center gap-3 p-6 cursor-pointer"
            >
              <span className="font-mono text-xs uppercase tracking-[0.16em] text-[#7dd3fc]">
                {t('studio:filmingMode.eyesOnLensBeat')}{' '}{safeIndex + 1}{' '}{t('studio:filmingMode.take')}{currentTakeNum}
              </span>
              <div
                key={countdownRemaining}
                className="animate-filming-countdown font-display text-[112px] sm:text-[148px] font-bold leading-none text-[#f7f8f8] tabular-nums"
              >
                {countdownRemaining}
              </div>
              <span className="text-xs text-[#8D99A6]">{t('studio:filmingMode.tapAnywhereToStartRightNow')}</span>
            </button>
          )}

          {/* Teleprompter Center Stage */}
          <div className="relative flex-1 min-h-0 flex flex-col overflow-hidden">
            {/* Subtle Lens Eye-Line Focus Indicator at Top */}
            {prefs.eyeLine === 'lens-top' && (
              <div
                data-testid="filming-lens-guide"
                className="shrink-0 flex items-center justify-center gap-2 py-1.5 bg-gradient-to-b from-[#38bdf8]/[0.08] to-transparent border-b border-[#38bdf8]/15"
              >
                <span className="w-1.5 h-1.5 rounded-full bg-[#38bdf8]" />
                <span className="font-mono text-[10px] uppercase tracking-[0.14em] text-[#7dd3fc]/90">
                  {t('studio:filmingMode.lensEyeLineZone')}
                </span>
                <span className="w-1.5 h-1.5 rounded-full bg-[#38bdf8]" />
              </div>
            )}

            {/* Quick Action Feedback Pill (anchored near bottom so lens zone & beat strip stay unobstructed) */}
            {actionToast && (
              <div
                role="status"
                data-testid="filming-action-toast"
                className="pointer-events-none absolute bottom-4 left-1/2 -translate-x-1/2 z-20 px-3.5 py-1.5 rounded-full bg-[#131820]/95 border border-[#38bdf8]/45 text-[11px] font-mono font-semibold text-[#7dd3fc] shadow-lg whitespace-nowrap"
              >
                {actionToast}
              </div>
            )}

            {prefs.readMode === 'continuous-scroll' ? (
              /* MODE B: Continuous Auto-Scroll Full-Script Teleprompter (Breath-Line Focus) */
              (() => {
                const scrollCueLines = buildTeleprompterCueLines(beats, prefs.wpm);
                const safeLineIdx =
                  scrollCueLines.length > 0
                    ? Math.max(0, Math.min(activeScrollLineIdx, scrollCueLines.length - 1))
                    : 0;
                return (
                  <div className="relative flex-1 min-h-0 flex flex-col">
                    {/* Fixed Eyeline Reading Focus Band in Upper Third */}
                    <div
                      aria-hidden="true"
                      className="pointer-events-none absolute inset-x-0 top-[14%] h-24 sm:h-28 border-y border-[#38bdf8]/30 bg-[#38bdf8]/[0.045] z-10"
                    />
                    <div
                      ref={scrollContainerRef}
                      data-testid="filming-continuous-scroll-stage"
                      className={`flex-1 min-h-0 overflow-y-auto px-5 sm:px-10 lg:px-16 pt-[15vh] pb-[45vh] scroll-auto ${
                        prefs.mirrorHorizontal ? 'scale-x-[-1]' : ''
                      }`}
                    >
                      <div className="max-w-3xl mx-auto space-y-5">
                        {scrollCueLines.map((cue, idx) => {
                          const isNewBeat =
                            idx === 0 || scrollCueLines[idx - 1].beatIndex !== cue.beatIndex;
                          const isActive = idx === safeLineIdx;
                          return (
                            <div key={cue.id} className={isNewBeat && idx > 0 ? 'pt-6' : ''}>
                              {isNewBeat && (
                                <div className="mb-2 flex items-center gap-2 font-mono text-[11px] uppercase tracking-[0.08em] text-[#38bdf8]">
                                  <span>
                                    {String(cue.beatIndex + 1).padStart(2, '0')} · {cue.beatLabel}
                                  </span>
                                  {cue.timeSegment && (
                                    <span className="text-[#8a8f98]">{cue.timeSegment}</span>
                                  )}
                                </div>
                              )}
                              <button
                                type="button"
                                data-testid={`filming-scroll-cue-line-${idx}`}
                                data-active={isActive ? 'true' : 'false'}
                                onClick={() => setActiveScrollLineIdx(idx)}
                                className={`w-full text-left border-l-2 pl-4 py-1.5 transition-opacity cursor-pointer ${
                                  isActive
                                    ? 'border-[#38bdf8] text-[#f7f8f8] opacity-100'
                                    : 'border-white/[0.1] text-[#d0d6e0] opacity-45 hover:opacity-85'
                                }`}
                              >
                                <p className={`font-sans font-semibold leading-[1.55] ${spokenSizeClass}`}>
                                  {renderStyledSpokenLine(cue.text)}
                                </p>
                              </button>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  </div>
                );
              })()
            ) : (
              /* MODE A: Beat-by-Beat Zero-Dead-Time Lens Stage */
              <div
                className={`flex-1 min-h-0 overflow-y-auto px-4 sm:px-8 lg:px-12 py-3 sm:py-6 flex flex-col ${
                  prefs.eyeLine === 'center' ? 'justify-between' : 'justify-start'
                }`}
              >
                {/* Compact Horizontal Beat Progress Strip */}
                <div className="flex items-center gap-1.5 overflow-x-auto scrollbar-none pb-2 shrink-0">
                  {beats.map((b, idx) => {
                    const rec = takeMap[b.id];
                    const isCurrent = idx === safeIndex;
                    return (
                      <button
                        key={b.id}
                        type="button"
                        onClick={() => {
                          setBeatIndex(idx);
                          setBeatElapsedSec(0);
                          setAutoPaceRunning(false);
                        }}
                        className={`inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-mono tabular-nums rounded-lg border transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                          isCurrent
                            ? 'bg-[#38bdf8] text-[#0B0D10] border-[#38bdf8] font-bold'
                            : rec?.nailed
                              ? 'bg-emerald-500/12 text-emerald-300 border-emerald-500/35 hover:border-emerald-400'
                              : 'bg-[#0E1218] text-[#8D99A6] border-white/[0.08] hover:border-[#38bdf8]/45 hover:text-[#F8FAFC]'
                        }`}
                      >
                        {rec?.nailed && !isCurrent && (
                          <Check className="w-3 h-3 shrink-0" aria-hidden="true" />
                        )}
                        <span>
                          {idx + 1}. {b.section}
                        </span>
                      </button>
                    );
                  })}
                </div>

                {voiceSyncActive && (voiceStatusMsg || lastVoiceCmd) && (
                  <div className="mb-3 flex flex-wrap items-center justify-between gap-2 px-3 py-1.5 bg-emerald-500/10 border border-emerald-500/35 rounded-lg text-[11px] font-mono text-emerald-300 shrink-0">
                    <span>
                      {lastVoiceCmd ? `${lastVoiceCmd} · ` : ''}
                      {voiceStatusMsg || t('studio:auto.sayNextBeatTakeTwo')}
                    </span>
                    <button
                      type="button"
                      onClick={() => setMatchedWordCount(0)}
                      className="inline-flex items-center gap-1 text-emerald-300 hover:text-white cursor-pointer"
                    >
                      <RotateCcw className="w-3 h-3" />
                      {t('studio:filmingMode.resetLine')}
                    </button>
                  </div>
                )}

                {/* Active Beat Spoken Teleprompter Card */}
                {currentBeat ? (
                  <div
                    key={currentBeat.id}
                    className={`animate-filming-beat w-full max-w-3xl mx-auto space-y-4 ${
                      prefs.eyeLine === 'center' ? 'my-auto py-4' : 'pt-2 sm:pt-4 pb-6'
                    }`}
                  >
                    {/* Beat Metadata + Take Counter Badge (Single compact row near lens) */}
                    <div className="flex items-center justify-between gap-2 text-[11px] font-mono tabular-nums">
                      <div className="flex items-center gap-1.5 min-w-0 text-[#8D99A6]">
                        <span className="text-[#7dd3fc] font-semibold uppercase truncate">
                          {currentBeat.section}
                        </span>
                        <span aria-hidden="true" className="shrink-0">·</span>
                        <span className="whitespace-nowrap shrink-0">
                          ~{currentBeatDuration}s
                          <span className="hidden sm:inline"> @ {prefs.wpm}{' '}{t('studio:filmingMode.wpm')}</span>
                        </span>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        <span
                          data-testid="filming-take-counter-badge"
                          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md border font-semibold whitespace-nowrap ${
                            currentBeatNailed
                              ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                              : 'bg-[#131820] border-white/[0.1] text-[#CBD5E1]'
                          }`}
                        >
                          {currentBeatNailed && <Star className="w-3 h-3 fill-current" />}
                          <span>
                            {t('studio:filmingMode.take2')}{currentTakeNum}
                            {currentBeatNailed ? t('studio:auto.nailed') : ''}
                          </span>
                        </span>
                      </div>
                    </div>

                    {currentBeat.onScreenText && (
                      <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-[#38bdf8]/12 border border-[#38bdf8]/30 font-mono text-xs sm:text-sm font-bold uppercase tracking-wider text-[#7dd3fc]">
                        <span>{t('studio:filmingMode.text2')}</span>
                        <span>{currentBeat.onScreenText}</span>
                      </div>
                    )}

                    {/* Primary High-Contrast Teleprompter Spoken Line */}
                    <p
                      data-testid="filming-spoken-line"
                      className={`font-sans font-semibold text-[#F8FAFC] tracking-[-0.01em] ${spokenSizeClass} ${
                        prefs.mirrorHorizontal ? 'scale-x-[-1]' : ''
                      }`}
                    >
                      {words.length > 0 && voiceSyncActive
                        ? words.map((word, idx) => (
                            <React.Fragment key={idx}>
                              <span
                                className={
                                  idx < matchedWordCount
                                    ? 'text-emerald-400 opacity-50 transition-colors'
                                    : idx === matchedWordCount
                                      ? 'text-[#7dd3fc] underline decoration-2 underline-offset-4'
                                      : 'text-[#F8FAFC]'
                                }
                              >
                                {word}
                              </span>
                              {idx < words.length - 1 ? ' ' : ''}
                            </React.Fragment>
                          ))
                        : renderStyledSpokenLine(currentSpokenText)}
                    </p>

                    {/* Live Beat Pace Bar */}
                    <div className="space-y-1">
                      <div className="h-1.5 w-full bg-white/[0.08] rounded-full overflow-hidden">
                        <div
                          className="h-full bg-gradient-to-r from-[#38bdf8] to-emerald-400 transition-all duration-150"
                          style={{ width: `${pacePercent}%` }}
                        />
                      </div>
                    </div>

                    {/* Up Next Peek (eliminates awkward pauses between beats!) */}
                    {nextBeat && (
                      <div
                        data-testid="filming-up-next-peek"
                        className="rounded-xl border border-white/[0.06] bg-[#0B0E13]/80 px-3.5 py-2.5 flex items-start gap-2.5"
                      >
                        <span className="font-mono text-[10px] uppercase tracking-wider text-[#64748B] shrink-0 pt-0.5">
                          {t('studio:filmingMode.upNext')}
                        </span>
                        <p className="text-xs sm:text-[13px] text-[#94A3B8] line-clamp-2 leading-snug">
                          {nextBeat.spokenScript ||
                            nextBeat.voiceover ||
                            nextBeat.visualCue ||
                            nextBeat.section}
                        </p>
                      </div>
                    )}

                    {/* Reference Frame (Blueprint Mode) */}
                    {currentBlueprintScene &&
                      (currentBlueprintScene.customImageDataUrl ||
                        currentBlueprintScene.thumbnailDataUrl) && (
                        <div className="flex flex-col sm:flex-row items-start gap-3 rounded-xl border border-white/[0.08] bg-[#0B0E13] p-3">
                          <img
                            src={
                              currentBlueprintScene.customImageDataUrl ||
                              currentBlueprintScene.thumbnailDataUrl
                            }
                            alt={t('studio:auto.referenceFrameForScene', { v1: currentBlueprintScene.sceneNumber })}
                            className="w-36 aspect-video rounded-lg object-cover border border-white/[0.1] shrink-0"
                          />
                          <div className="space-y-1 text-xs">
                            <div className="font-mono text-[#7dd3fc] font-semibold">
                              {t('studio:filmingMode.referenceFrameScene')}{currentBlueprintScene.sceneNumber}
                            </div>
                            <div className="text-[#E2EBEE]">
                              {currentBlueprintScene.actionAndSubject}
                            </div>
                            <div className="text-[#8D99A6]">
                              {currentBlueprintScene.lightingAndFraming}
                            </div>
                          </div>
                        </div>
                      )}

                    {/* Compact Collapsible Camera & Visual Cue (always visible on sm+, toggleable on narrow portrait phone) */}
                    {(currentBeat.visualCue ||
                      currentBeat.cameraAndFraming ||
                      currentBeat.actionAndLighting ||
                      currentBeat.audioOrCutCue) && (
                      <div className="rounded-xl bg-[#0B0E13] border border-white/[0.08] overflow-hidden">
                        <button
                          type="button"
                          onClick={() => setCueExpandedMobile((v) => !v)}
                          className="w-full sm:cursor-default px-3.5 py-2.5 flex items-center justify-between gap-2 text-left"
                        >
                          <span className="inline-flex items-center gap-1.5 text-[10.5px] font-mono uppercase tracking-wider text-[#7dd3fc]">
                            <Camera className="w-3.5 h-3.5" aria-hidden="true" />
                            <span>
                              {isBlueprintMode
                                ? t('studio:auto.cameraSpecsCutTrigger')
                                : t('studio:auto.cameraDeliveryCue')}
                            </span>
                          </span>
                          <span className="sm:hidden text-[#8D99A6]">
                            {cueExpandedMobile ? (
                              <ChevronUp className="w-4 h-4" />
                            ) : (
                              <ChevronDown className="w-4 h-4" />
                            )}
                          </span>
                        </button>
                        <div
                          className={`${
                            cueExpandedMobile ? 'block' : 'hidden sm:block'
                          } px-3.5 pb-3 space-y-2 border-t border-white/[0.06] pt-2.5`}
                        >
                          {(currentBeat.cameraAndFraming || currentBeat.audioOrCutCue) && (
                            <div className="flex flex-wrap gap-1.5 text-[11px] font-mono">
                              {currentBeat.cameraAndFraming && (
                                <span className="px-2 py-0.5 rounded bg-white/[0.04] border border-white/[0.08] text-[#E4E4E7]">
                                  {t('studio:filmingMode.camera2')}{' '}{currentBeat.cameraAndFraming}
                                </span>
                              )}
                              {currentBeat.audioOrCutCue && (
                                <span className="px-2 py-0.5 rounded bg-[#38bdf8]/12 border border-[#38bdf8]/30 text-[#7dd3fc]">
                                  {t('studio:filmingMode.cut')}{' '}{currentBeat.audioOrCutCue}
                                </span>
                              )}
                            </div>
                          )}
                          {(currentBeat.actionAndLighting || currentBeat.visualCue) && (
                            <p className="text-xs sm:text-sm text-[#CBD5E1] leading-relaxed">
                              {currentBeat.actionAndLighting || currentBeat.visualCue}
                            </p>
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                ) : (
                  <p className="text-sm text-[#8D99A6] my-10 text-center">
                    {t('studio:filmingMode.noTimelineBeatsInThisScript')}
                  </p>
                )}
              </div>
            )}
          </div>

          {/* Desktop Right Rail (lg+) */}
          {(showShotList || directorEyeOpen) && (
            <aside
              aria-label={t('studio:filmingMode.directorEyeAndShootDayShot')}
              className="hidden lg:block w-[370px] xl:w-[410px] border-l border-white/[0.08] bg-[#0B0E13] p-5 overflow-y-auto shrink-0"
            >
              {renderRightRailContent()}
            </aside>
          )}

          {/* Mobile & Tablet (< lg) Focused Overlay Sheet for Shots / Director Eye */}
          {(showShotList || directorEyeOpen) && (
            <div
              data-testid="filming-mobile-rail-sheet"
              className="lg:hidden absolute inset-0 z-20 bg-[#06080B]/95 backdrop-blur-md flex flex-col overflow-hidden"
            >
              <div className="flex items-center justify-between gap-2 px-4 py-3 border-b border-white/[0.08] bg-[#0B0E13] shrink-0">
                <span className="font-mono text-xs font-semibold uppercase tracking-wider text-[#7dd3fc]">
                  {directorEyeOpen && showShotList
                    ? t('studio:auto.directorEyeShotChecklist')
                    : directorEyeOpen
                      ? t('studio:auto.directorEyeCamera')
                      : t('studio:auto.shotChecklist', { v1: checkedCount, v2: checklist.length })}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setShowShotList(false);
                    setDirectorEyeOpen(false);
                  }}
                  className="inline-flex items-center gap-1 min-h-[36px] px-3 rounded-lg bg-[#131820] border border-white/[0.12] text-xs font-semibold text-[#F8FAFC] cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                  <span>{t('studio:filmingMode.backToScript')}</span>
                </button>
              </div>
              <div className="flex-1 overflow-y-auto p-4">{renderRightRailContent()}</div>
            </div>
          )}
        </div>

        {/* 4. Zero-Dead-Time Pinned Thumb Action Dock */}
        <footer className="shrink-0 border-t border-white/[0.08] bg-[#0B0E13] px-3 sm:px-5 py-2.5 pb-safe flex flex-wrap items-center justify-between gap-2 min-w-0">
          {/* Prev Beat */}
          <button
            type="button"
            disabled={safeIndex <= 0}
            onClick={() => {
              setBeatElapsedSec(0);
              setAutoPaceRunning(false);
              setBeatIndex((prev) => Math.max(0, prev - 1));
            }}
            aria-label={t('studio:filmingMode.previousBeat')}
            className="inline-flex items-center justify-center gap-1 min-h-[46px] px-3 sm:px-4 text-xs sm:text-sm font-semibold text-[#CBD5E1] bg-[#131820] hover:bg-[#1B222D] border border-white/[0.1] rounded-xl cursor-pointer disabled:opacity-30 disabled:cursor-not-allowed whitespace-nowrap shrink-0"
          >
            <ChevronLeft className="w-4 h-4" aria-hidden="true" />
            <span className="hidden sm:inline">{t('studio:filmingMode.prev')}</span>
          </button>

          {/* Center Zero-Dead-Time Recording Controls: Play/Pause + 1-Tap Retake (3s) */}
          <div className="flex flex-wrap items-center justify-center gap-1.5 sm:gap-2 min-w-0">
            <button
              type="button"
              data-testid="filming-play-pause-btn"
              onClick={handleTogglePlayPause}
              className={`inline-flex items-center justify-center gap-1.5 min-h-[46px] px-3.5 sm:px-5 text-xs sm:text-sm font-semibold rounded-xl border transition-colors cursor-pointer whitespace-nowrap ${
                autoPaceRunning
                  ? 'bg-[#38bdf8]/20 text-[#7dd3fc] border-[#38bdf8]/60'
                  : 'bg-[#131820] text-[#F8FAFC] border-white/[0.14] hover:border-[#38bdf8]/55'
              }`}
            >
              {autoPaceRunning ? (
                <>
                  <Pause className="w-4 h-4 shrink-0" aria-hidden="true" />
                  <span>{t('studio:filmingMode.pause')}</span>
                </>
              ) : (
                <>
                  <Play className="w-4 h-4 text-[#38bdf8] shrink-0" aria-hidden="true" />
                  <span>
                    {prefs.readMode === 'continuous-scroll'
                      ? t('studio:auto.scroll')
                      : prefs.countdownSec > 0
                        ? `Go (${prefs.countdownSec}s)`
                        : t('studio:filmingMode.pace')}
                  </span>
                </>
              )}
            </button>

            <button
              type="button"
              data-testid="filming-retake-beat-btn"
              onClick={handleRetakeCurrentBeat}
              title={t('studio:filmingMode.resetThisBeatAndLaunchInstant')}
              className="inline-flex items-center justify-center gap-1.5 min-h-[46px] px-3 sm:px-4 text-xs sm:text-sm font-semibold text-[#7dd3fc] bg-[#38bdf8]/12 hover:bg-[#38bdf8]/22 border border-[#38bdf8]/40 rounded-xl cursor-pointer whitespace-nowrap"
            >
              <RotateCcw className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              <span>{t('studio:filmingMode.retake')}</span>
            </button>
          </div>

          {/* Right Primary Progression: Nail & Next -> or Finish & Mark Shot */}
          {script && safeIndex >= beats.length - 1 ? (
            <button
              type="button"
              data-testid="filming-footer-mark-shot-btn"
              onClick={() => {
                if (currentBeat) {
                  setTakeMap((prev) => markBeatNailed(prev, currentBeat.id, true));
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
              className="inline-flex items-center justify-center gap-1.5 min-h-[46px] px-3.5 sm:px-5 text-xs sm:text-sm font-semibold text-[#0B0D10] bg-emerald-400 hover:bg-emerald-300 rounded-xl cursor-pointer whitespace-nowrap shrink-0"
            >
              <Check className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>{alreadyShot ? t('studio:auto.markedShot') : t('studio:auto.finishShot')}</span>
            </button>
          ) : (
            <button
              type="button"
              data-testid="filming-nail-next-btn"
              disabled={safeIndex >= beats.length - 1}
              onClick={handleNailBeatAndNext}
              className="inline-flex items-center justify-center gap-1.5 min-h-[46px] px-3.5 sm:px-5 text-xs sm:text-sm font-semibold text-[#0B0D10] bg-[#38bdf8] hover:bg-[#7dd3fc] rounded-xl cursor-pointer disabled:opacity-30 disabled:cursor-not-allowed whitespace-nowrap shrink-0"
            >
              <span className="sm:hidden">{t('studio:filmingMode.next')}</span>
              <span className="hidden sm:inline">{t('studio:filmingMode.nailNext')}</span>
              <ChevronRight className="w-4 h-4 shrink-0" aria-hidden="true" />
            </button>
          )}
        </footer>
      </div>
    </OverlayPortal>
  );
};
