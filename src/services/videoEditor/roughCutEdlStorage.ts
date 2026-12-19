import type { RoughCutSegment } from './audioSilenceAnalyzer';
import type {
  CaptionAnimationStyle,
  CaptionCue,
  CaptionPlacement,
  CaptionStylePreset,
} from './captionEngine';
import type {
  BrollOverlayItem,
  ClipRole,
  RoughCutClipFingerprint,
} from './multiClipPool';
import type { PunchInScalePct, ZoomCutMode } from './punchInPlanner';
import { sanitizeSfxCues, type RoughCutSfxCue } from './sfxLayerEngine';
import type { VoicePolishPreset } from './voicePolishChain';

export const ROUGH_CUT_EDL_VERSION = 1 as const;
export const MAX_ROUGH_CUT_EDL_BYTES = 24 * 1024;
const LOCAL_STORAGE_PREFIX = 'ytm_rough_cut_edl_v1:';

export interface RoughCutFileFingerprint {
  name: string;
  sizeBytes: number;
  durationSec: number;
}

export interface RoughCutAutoPunchInConfig {
  enabled: boolean;
  scalePct: PunchInScalePct;
  mode?: ZoomCutMode;
}

export interface RoughCutMusicLaneConfig {
  trackId?: string;
  sourceType: 'library' | 'sfx' | 'local';
  title: string;
  artist?: string;
  streamUrl?: string;
  enabled: boolean;
  duckingEnabled: boolean;
  baseVolumeDb: number;
  duckedVolumeDb: number;
  startOffsetSec: number;
}

export interface RoughCutEdl {
  version: 1;
  fileFingerprint: RoughCutFileFingerprint;
  clips?: RoughCutClipFingerprint[];
  brollOverlays?: BrollOverlayItem[];
  musicLane?: RoughCutMusicLaneConfig;
  sfxCues?: RoughCutSfxCue[];
  silenceSettings: {
    silenceThresholdDb: number;
    minSilenceSec: number;
    paddingMs: number;
  };
  voicePreset: VoicePolishPreset;
  normalizeTo14Lufs: boolean;
  autoPunchIn: RoughCutAutoPunchInConfig;
  safeZoneOverlay: boolean;
  segments: RoughCutSegment[];
  captions: {
    enabled: boolean;
    stylePreset: CaptionStylePreset;
    animationStyle?: CaptionAnimationStyle;
    placement: CaptionPlacement;
    cues: CaptionCue[];
  };
  aiSummary?: string;
  missingBeats?: number[];
  updatedAt: string;
}

function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

function sanitizeVoicePreset(raw: unknown): VoicePolishPreset {
  if (raw === 'off' || raw === 'clean_voice' || raw === 'broadcast') return raw;
  return 'clean_voice';
}

function sanitizeScalePct(raw: unknown): PunchInScalePct {
  const num = Number(raw);
  if (num === 108 || num === 112 || num === 116) return num;
  return 112;
}

function sanitizeCaptionStyle(raw: unknown): CaptionStylePreset {
  if (raw === 'dna_clean' || raw === 'high_contrast_pill' || raw === 'minimal_cinema') return raw;
  return 'dna_clean';
}

function sanitizeCaptionPlacement(raw: unknown): CaptionPlacement {
  return raw === 'center' ? 'center' : 'lower_third';
}

function sanitizeCaptionAnimationStyle(raw: unknown): CaptionAnimationStyle {
  if (raw === 'pop' || raw === 'slide_up' || raw === 'karaoke_glow' || raw === 'none') {
    return raw;
  }
  return 'pop';
}

function sanitizeZoomCutMode(raw: unknown): ZoomCutMode {
  if (raw === 'alternating_cuts' || raw === 'hook_punch' || raw === 'dynamic_beats') {
    return raw;
  }
  return 'alternating_cuts';
}

/**
 * Normalizes and strictly caps a RoughCutEdl payload at <= 24 KB with ZERO binary data,
 * safe for persistence inside existing `studio_records` script JSON and `localStorage`.
 */
export function sanitizeRoughCutEdl(raw: unknown): RoughCutEdl | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const fpRaw = (obj.fileFingerprint && typeof obj.fileFingerprint === 'object'
    ? obj.fileFingerprint
    : {}) as Record<string, unknown>;

  const name = typeof fpRaw.name === 'string' ? fpRaw.name.trim().slice(0, 140) : '';
  const sizeBytes = Math.max(0, Math.round(Number(fpRaw.sizeBytes) || 0));
  const durationSec = Math.max(0, Math.round((Number(fpRaw.durationSec) || 0) * 1000) / 1000);
  if (!name && sizeBytes === 0 && durationSec === 0) return null;

  const silenceRaw = (obj.silenceSettings && typeof obj.silenceSettings === 'object'
    ? obj.silenceSettings
    : {}) as Record<string, unknown>;
  const punchRaw = (obj.autoPunchIn && typeof obj.autoPunchIn === 'object'
    ? obj.autoPunchIn
    : {}) as Record<string, unknown>;
  const captionsRaw = (obj.captions && typeof obj.captions === 'object'
    ? obj.captions
    : {}) as Record<string, unknown>;

  const rawSegments = Array.isArray(obj.segments) ? obj.segments : [];
  const segments: RoughCutSegment[] = rawSegments
    .slice(0, 140)
    .map((s, idx): RoughCutSegment | null => {
      if (!s || typeof s !== 'object') return null;
      const seg = s as Record<string, unknown>;
      const startSec = Math.max(0, Math.round((Number(seg.startSec) || 0) * 1000) / 1000);
      const endSec = Math.max(startSec, Math.round((Number(seg.endSec) || 0) * 1000) / 1000);
      if (endSec <= startSec) return null;
      const kind =
        seg.kind === 'silence' || seg.kind === 'retake' || seg.kind === 'filler'
          ? seg.kind
          : 'speech';
      return {
        id: typeof seg.id === 'string' && seg.id.trim() ? seg.id.trim().slice(0, 48) : `seg-${idx}`,
        ...(typeof seg.clipId === 'string' && seg.clipId.trim()
          ? { clipId: seg.clipId.trim().slice(0, 48) }
          : {}),
        startSec,
        endSec,
        kind,
        enabled: Boolean(seg.enabled),
        ...(typeof seg.matchedBeatIndex === 'number' && Number.isFinite(seg.matchedBeatIndex)
          ? { matchedBeatIndex: Math.round(seg.matchedBeatIndex) }
          : {}),
        ...(typeof seg.transcriptSnippet === 'string' && seg.transcriptSnippet.trim()
          ? { transcriptSnippet: seg.transcriptSnippet.trim().slice(0, 140) }
          : {}),
        ...(typeof seg.reason === 'string' && seg.reason.trim()
          ? { reason: seg.reason.trim().slice(0, 80) }
          : {}),
        ...(seg.manualOverride ? { manualOverride: true } : {}),
      };
    })
    .filter((s): s is RoughCutSegment => Boolean(s));

  const rawCues = Array.isArray(captionsRaw.cues) ? captionsRaw.cues : [];
  const cues: CaptionCue[] = rawCues
    .slice(0, 220)
    .map((c, idx): CaptionCue | null => {
      if (!c || typeof c !== 'object') return null;
      const cue = c as Record<string, unknown>;
      const startSec = Math.max(0, Math.round((Number(cue.startSec) || 0) * 1000) / 1000);
      const endSec = Math.max(startSec, Math.round((Number(cue.endSec) || 0) * 1000) / 1000);
      const text = typeof cue.text === 'string' ? cue.text.trim().slice(0, 100) : '';
      if (!text || endSec <= startSec) return null;
      return {
        id: typeof cue.id === 'string' && cue.id.trim() ? cue.id.trim().slice(0, 40) : `cue-${idx}`,
        ...(typeof cue.clipId === 'string' && cue.clipId.trim()
          ? { clipId: cue.clipId.trim().slice(0, 48) }
          : {}),
        startSec,
        endSec,
        text,
      };
    })
    .filter((c): c is CaptionCue => Boolean(c));

  const rawClips = Array.isArray(obj.clips) ? obj.clips : [];
  const clips: RoughCutClipFingerprint[] = rawClips
    .slice(0, 16)
    .map((c, idx): RoughCutClipFingerprint | null => {
      if (!c || typeof c !== 'object') return null;
      const rec = c as Record<string, unknown>;
      const fileName = typeof rec.fileName === 'string' ? rec.fileName.trim().slice(0, 120) : '';
      if (!fileName) return null;
      const role: ClipRole =
        rec.role === 'broll' || rec.role === 'talking_head' ? rec.role : 'auto';
      return {
        clipId:
          typeof rec.clipId === 'string' && rec.clipId.trim()
            ? rec.clipId.trim().slice(0, 48)
            : `clip-${idx}`,
        fileName,
        sizeBytes: Math.max(0, Math.round(Number(rec.sizeBytes) || 0)),
        durationSec: Math.max(0, Math.round((Number(rec.durationSec) || 0) * 1000) / 1000),
        role,
      };
    })
    .filter((c): c is RoughCutClipFingerprint => Boolean(c));

  const rawBroll = Array.isArray(obj.brollOverlays) ? obj.brollOverlays : [];
  const brollOverlays: BrollOverlayItem[] = rawBroll
    .slice(0, 24)
    .map((b, idx): BrollOverlayItem | null => {
      if (!b || typeof b !== 'object') return null;
      const rec = b as Record<string, unknown>;
      const clipId = typeof rec.clipId === 'string' ? rec.clipId.trim().slice(0, 48) : '';
      const srcStart = Math.max(0, Math.round((Number(rec.sourceStartSec) || 0) * 1000) / 1000);
      const srcEnd = Math.max(srcStart, Math.round((Number(rec.sourceEndSec) || 0) * 1000) / 1000);
      const tlStart = Math.max(0, Math.round((Number(rec.timelineStartSec) || 0) * 1000) / 1000);
      const tlEnd = Math.max(tlStart, Math.round((Number(rec.timelineEndSec) || 0) * 1000) / 1000);
      if (!clipId || srcEnd <= srcStart || tlEnd <= tlStart) return null;
      return {
        id: typeof rec.id === 'string' && rec.id.trim() ? rec.id.trim().slice(0, 40) : `broll-${idx}`,
        clipId,
        sourceStartSec: srcStart,
        sourceEndSec: srcEnd,
        timelineStartSec: tlStart,
        timelineEndSec: tlEnd,
        ...(typeof rec.targetBeatIndex === 'number' && Number.isFinite(rec.targetBeatIndex)
          ? { targetBeatIndex: Math.round(rec.targetBeatIndex) }
          : {}),
        reason: typeof rec.reason === 'string' ? rec.reason.trim().slice(0, 120) : 'B-roll cutaway',
        enabled: rec.enabled !== false,
      };
    })
    .filter((b): b is BrollOverlayItem => Boolean(b));

  const rawMusic =
    obj.musicLane && typeof obj.musicLane === 'object'
      ? (obj.musicLane as Record<string, unknown>)
      : null;
  const musicLane: RoughCutMusicLaneConfig | undefined =
    rawMusic && typeof rawMusic.title === 'string' && rawMusic.title.trim()
      ? {
          ...(typeof rawMusic.trackId === 'string' && rawMusic.trackId.trim()
            ? { trackId: rawMusic.trackId.trim().slice(0, 80) }
            : {}),
          sourceType:
            rawMusic.sourceType === 'sfx' || rawMusic.sourceType === 'local'
              ? rawMusic.sourceType
              : 'library',
          title: rawMusic.title.trim().slice(0, 120),
          ...(typeof rawMusic.artist === 'string' && rawMusic.artist.trim()
            ? { artist: rawMusic.artist.trim().slice(0, 80) }
            : {}),
          ...(typeof rawMusic.streamUrl === 'string' &&
          rawMusic.streamUrl.trim() &&
          !/^data:|^blob:/i.test(rawMusic.streamUrl.trim())
            ? { streamUrl: rawMusic.streamUrl.trim().slice(0, 500) }
            : {}),
          enabled: rawMusic.enabled !== false,
          duckingEnabled: rawMusic.duckingEnabled !== false,
          baseVolumeDb: clamp(Number(rawMusic.baseVolumeDb ?? -6) || -6, -40, 0),
          duckedVolumeDb: clamp(Number(rawMusic.duckedVolumeDb ?? -18) || -18, -48, 0),
          startOffsetSec: Math.max(0, Math.round((Number(rawMusic.startOffsetSec) || 0) * 100) / 100),
        }
      : undefined;

  const sfxCues = sanitizeSfxCues(obj.sfxCues);

  const edl: RoughCutEdl = {
    version: ROUGH_CUT_EDL_VERSION,
    fileFingerprint: {
      name,
      sizeBytes,
      durationSec,
    },
    ...(clips.length > 0 ? { clips } : {}),
    ...(brollOverlays.length > 0 ? { brollOverlays } : {}),
    ...(musicLane ? { musicLane } : {}),
    ...(sfxCues.length > 0 ? { sfxCues } : {}),
    silenceSettings: {
      silenceThresholdDb: clamp(Number(silenceRaw.silenceThresholdDb ?? -34) || -34, -50, -20),
      minSilenceSec: clamp(Number(silenceRaw.minSilenceSec ?? 0.45) || 0.45, 0.2, 1.2),
      paddingMs: clamp(Number(silenceRaw.paddingMs ?? 100) || 100, 40, 200),
    },
    voicePreset: sanitizeVoicePreset(obj.voicePreset),
    normalizeTo14Lufs: obj.normalizeTo14Lufs !== false,
    autoPunchIn: {
      enabled: punchRaw.enabled !== false,
      scalePct: sanitizeScalePct(punchRaw.scalePct),
      ...(punchRaw.mode ? { mode: sanitizeZoomCutMode(punchRaw.mode) } : {}),
    },
    safeZoneOverlay: Boolean(obj.safeZoneOverlay),
    segments,
    captions: {
      enabled: Boolean(captionsRaw.enabled),
      stylePreset: sanitizeCaptionStyle(captionsRaw.stylePreset),
      ...(captionsRaw.animationStyle
        ? { animationStyle: sanitizeCaptionAnimationStyle(captionsRaw.animationStyle) }
        : {}),
      placement: sanitizeCaptionPlacement(captionsRaw.placement),
      cues,
    },
    ...(typeof obj.aiSummary === 'string' && obj.aiSummary.trim()
      ? { aiSummary: obj.aiSummary.trim().slice(0, 220) }
      : {}),
    ...(Array.isArray(obj.missingBeats)
      ? {
          missingBeats: obj.missingBeats
            .map((n) => Math.round(Number(n)))
            .filter((n) => Number.isInteger(n) && n > 0)
            .slice(0, 24),
        }
      : {}),
    updatedAt:
      typeof obj.updatedAt === 'string' && obj.updatedAt.trim()
        ? obj.updatedAt
        : new Date().toISOString(),
  };

  // Enforce strict <= 24 KB serialized size cap by trimming optional transcript snippets or oldest cues
  let serialized = JSON.stringify(edl);
  if (serialized.length > MAX_ROUGH_CUT_EDL_BYTES) {
    edl.segments = edl.segments.map((seg) => ({
      ...seg,
      transcriptSnippet: seg.transcriptSnippet ? seg.transcriptSnippet.slice(0, 64) : undefined,
      reason: undefined,
    }));
    serialized = JSON.stringify(edl);
  }
  while (serialized.length > MAX_ROUGH_CUT_EDL_BYTES && edl.captions.cues.length > 0) {
    edl.captions.cues = edl.captions.cues.slice(0, Math.floor(edl.captions.cues.length * 0.75));
    serialized = JSON.stringify(edl);
  }
  while (serialized.length > MAX_ROUGH_CUT_EDL_BYTES && edl.segments.length > 1) {
    edl.segments = edl.segments.slice(0, Math.floor(edl.segments.length * 0.75));
    serialized = JSON.stringify(edl);
  }
  if (serialized.length > MAX_ROUGH_CUT_EDL_BYTES && edl.brollOverlays && edl.brollOverlays.length > 0) {
    edl.brollOverlays = edl.brollOverlays.slice(0, 8);
  }

  return edl;
}

/**
 * Checks whether a newly picked local file matches a saved EDL fingerprint
 * (exact name + sizeBytes match, OR matching duration within ±0.5 seconds).
 */
export function doesFileMatchEdlFingerprint(
  file: { name: string; size: number; durationSec?: number },
  fingerprint?: RoughCutFileFingerprint | null
): boolean {
  if (!fingerprint) return false;
  const sameName =
    Boolean(file.name) &&
    Boolean(fingerprint.name) &&
    file.name.trim().toLowerCase() === fingerprint.name.trim().toLowerCase();
  const sameSize =
    file.size > 0 && fingerprint.sizeBytes > 0 && file.size === fingerprint.sizeBytes;
  if (sameName && sameSize) return true;

  if (
    typeof file.durationSec === 'number' &&
    Number.isFinite(file.durationSec) &&
    file.durationSec > 0.2 &&
    fingerprint.durationSec > 0.2 &&
    Math.abs(file.durationSec - fingerprint.durationSec) <= 0.5
  ) {
    return true;
  }

  return false;
}

export function getRoughCutEdlStorageKey(scriptId: string): string {
  return `${LOCAL_STORAGE_PREFIX}${String(scriptId || 'default').trim()}`;
}

export function saveLocalRoughCutEdl(scriptId: string, edl: RoughCutEdl): RoughCutEdl | null {
  const clean = sanitizeRoughCutEdl(edl);
  if (!clean || !scriptId) return null;
  if (typeof window !== 'undefined' && window.localStorage) {
    try {
      window.localStorage.setItem(getRoughCutEdlStorageKey(scriptId), JSON.stringify(clean));
    } catch {
      // Ignore storage quota errors cleanly
    }
  }
  return clean;
}

export function loadLocalRoughCutEdl(scriptId: string): RoughCutEdl | null {
  if (!scriptId || typeof window === 'undefined' || !window.localStorage) return null;
  try {
    const raw = window.localStorage.getItem(getRoughCutEdlStorageKey(scriptId));
    if (!raw) return null;
    return sanitizeRoughCutEdl(JSON.parse(raw));
  } catch {
    return null;
  }
}

export function clearLocalRoughCutEdl(scriptId: string): void {
  if (!scriptId || typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.removeItem(getRoughCutEdlStorageKey(scriptId));
  } catch {
    // ignore
  }
}

/**
 * Resolves the newest sanitized RoughCutEdl between the ScriptBlueprint payload (from `studio_records`)
 * and localStorage fallback cache.
 */
export function resolveBestRoughCutEdl(
  scriptId: string,
  scriptEdl?: unknown
): RoughCutEdl | null {
  const cloudClean = sanitizeRoughCutEdl(scriptEdl);
  const localClean = loadLocalRoughCutEdl(scriptId);
  if (cloudClean && localClean) {
    const cloudMs = Date.parse(cloudClean.updatedAt || '') || 0;
    const localMs = Date.parse(localClean.updatedAt || '') || 0;
    return localMs > cloudMs ? localClean : cloudClean;
  }
  return cloudClean ?? localClean ?? null;
}
