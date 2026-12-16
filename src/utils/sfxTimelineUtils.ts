/**
 * Pure, framework-agnostic timing and duration helpers for the Sound Effects (SFX Vault) player.
 *
 * Guarantees:
 *  - Authoritative audio duration (decoded AudioBuffer > finite HTMLAudioElement.duration >
 *    previously measured duration for the SAME track ID > unverified DB duration_ms fallback).
 *  - Strict guards against NaN, Infinity, 0, and negative values (never divides by invalid duration).
 *  - Frame-accurate 60fps RAF lifecycle scoped by monotonic session ID so switching tracks,
 *    pausing, resuming, seeking, or ending can never leak stale durations or orphan loops.
 */

export interface SfxDurationInputs {
  /** Sample-accurate decoded Web Audio buffer duration in seconds, when available. */
  decodedDurationSec?: number | null;
  /** HTMLAudioElement.duration in seconds (updated on loadedmetadata / durationchange). */
  mediaDurationSec?: number | null;
  /** Previously measured real duration in seconds for this exact track ID. */
  cachedRealDurationSec?: number | null;
  /** Unverified database duration_ms estimate (used ONLY until real metadata loads). */
  fallbackDurationMs?: number | null;
}

export type SfxPlaybackStatus = 'idle' | 'loading' | 'playing' | 'paused' | 'ended';

export interface SfxTimelineState {
  sessionId: number;
  activeTrackId: string | null;
  status: SfxPlaybackStatus;
  /** Normalized playback progress strictly clamped to [0, 1]. */
  progress: number;
  /** Authoritative duration in seconds for `activeTrackId`, or null if unknown. */
  effectiveDurationSec: number | null;
  /** True once `effectiveDurationSec` came from real audio metadata/decoding rather than DB estimate. */
  hasAuthoritativeDuration: boolean;
}

export interface RafDriver {
  requestFrame: (cb: () => void) => number;
  cancelFrame: (id: number) => void;
}

/** Returns true only when `value` is a finite, strictly positive duration in seconds. */
export function isValidAudioDuration(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0;
}

/**
 * Resolves the best available duration in seconds for a sound effect.
 * Real measured audio duration always overrides unverified DB `duration_ms`.
 */
export function resolveAuthoritativeDurationSec(inputs: SfxDurationInputs): {
  durationSec: number | null;
  isAuthoritative: boolean;
} {
  if (isValidAudioDuration(inputs.decodedDurationSec)) {
    return { durationSec: inputs.decodedDurationSec, isAuthoritative: true };
  }
  if (isValidAudioDuration(inputs.mediaDurationSec)) {
    return { durationSec: inputs.mediaDurationSec, isAuthoritative: true };
  }
  if (isValidAudioDuration(inputs.cachedRealDurationSec)) {
    return { durationSec: inputs.cachedRealDurationSec, isAuthoritative: true };
  }
  if (
    typeof inputs.fallbackDurationMs === 'number' &&
    Number.isFinite(inputs.fallbackDurationMs) &&
    inputs.fallbackDurationMs > 0
  ) {
    return { durationSec: inputs.fallbackDurationMs / 1000, isAuthoritative: false };
  }
  return { durationSec: null, isAuthoritative: false };
}

/**
 * Computes normalized playhead progress in [0, 1].
 * Never returns NaN, Infinity, or out-of-range values.
 */
export function computeTimelineProgress(params: {
  currentTimeSec: number;
  effectiveDurationSec: number | null;
  ended?: boolean;
}): number {
  if (params.ended) return 1;
  const dur = params.effectiveDurationSec;
  if (!isValidAudioDuration(dur)) return 0;
  const cur =
    typeof params.currentTimeSec === 'number' && Number.isFinite(params.currentTimeSec)
      ? params.currentTimeSec
      : 0;
  if (cur <= 0) return 0;
  const ratio = cur / dur;
  if (!Number.isFinite(ratio)) return 0;
  return Math.min(1, Math.max(0, ratio));
}

/**
 * Computes a clamped seek timestamp in [0, effectiveDurationSec] from a normalized [0, 1] ratio.
 * Returns null if `effectiveDurationSec` is not yet valid.
 */
export function computeSeekTimeSec(
  ratio: number,
  effectiveDurationSec: number | null
): number | null {
  if (!isValidAudioDuration(effectiveDurationSec)) return null;
  if (typeof ratio !== 'number' || !Number.isFinite(ratio)) return 0;
  const clampedRatio = Math.min(1, Math.max(0, ratio));
  return Math.min(effectiveDurationSec, Math.max(0, clampedRatio * effectiveDurationSec));
}

/**
 * Formats an authoritative duration (seconds) or fallback duration_ms for the card duration badge,
 * ensuring the displayed label always matches the exact duration driving the playhead.
 */
export function formatAuthoritativeSfxDuration(
  authoritativeDurationSec: number | null | undefined,
  fallbackDurationMs?: number | null | undefined
): string {
  const { durationSec } = resolveAuthoritativeDurationSec({
    mediaDurationSec: authoritativeDurationSec,
    fallbackDurationMs,
  });
  if (!isValidAudioDuration(durationSec)) return '—';
  if (durationSec < 1) return `${Math.round(durationSec * 1000)}ms`;
  if (durationSec < 10) return `${durationSec.toFixed(2)}s`;
  return `${durationSec.toFixed(1)}s`;
}

/**
 * Stateful timeline session coordinator for single-instance audio playback with 60fps RAF updates.
 * Strictly scopes sessionId, progress, duration, and animation loops so switching tracks rapidly
 * never leaks stale durations or leaves orphaned animation frames.
 */
export class SfxTimelineSessionController {
  private state: SfxTimelineState = {
    sessionId: 0,
    activeTrackId: null,
    status: 'idle',
    progress: 0,
    effectiveDurationSec: null,
    hasAuthoritativeDuration: false,
  };

  private readonly realDurationsByTrack = new Map<string, number>();
  private readonly decodedDurationsByTrack = new Map<string, number>();
  private activeFallbackDurationMs: number | null = null;
  private rafId: number | null = null;
  private readonly raf: RafDriver;
  private readonly onStateChange?: (state: SfxTimelineState) => void;

  constructor(opts?: {
    raf?: RafDriver;
    onStateChange?: (state: SfxTimelineState) => void;
  }) {
    this.raf = opts?.raf ?? {
      requestFrame: (cb) => window.requestAnimationFrame(cb),
      cancelFrame: (id) => window.cancelAnimationFrame(id),
    };
    this.onStateChange = opts?.onStateChange;
  }

  getState(): SfxTimelineState {
    return { ...this.state };
  }

  getMeasuredDurationSec(trackId: string): number | null {
    const decoded = this.decodedDurationsByTrack.get(trackId);
    if (isValidAudioDuration(decoded)) return decoded;
    const media = this.realDurationsByTrack.get(trackId);
    if (isValidAudioDuration(media)) return media;
    return null;
  }

  isLoopActive(): boolean {
    return this.rafId !== null;
  }

  cancelLoop(): void {
    if (this.rafId !== null) {
      this.raf.cancelFrame(this.rafId);
      this.rafId = null;
    }
  }

  private emit(): void {
    this.onStateChange?.(this.getState());
  }

  /**
   * Begins a new track session, cancelling any prior animation loop and clearing all previous
   * track duration/progress state so Track A can never bleed into Track B.
   */
  beginTrack(
    trackId: string,
    fallbackDurationMs?: number | null,
    initialStatus: 'loading' | 'playing' = 'loading'
  ): number {
    this.cancelLoop();
    const nextSeq = this.state.sessionId + 1;
    this.activeFallbackDurationMs =
      typeof fallbackDurationMs === 'number' &&
      Number.isFinite(fallbackDurationMs) &&
      fallbackDurationMs > 0
        ? fallbackDurationMs
        : null;

    const resolved = resolveAuthoritativeDurationSec({
      decodedDurationSec: this.decodedDurationsByTrack.get(trackId) ?? null,
      cachedRealDurationSec: this.realDurationsByTrack.get(trackId) ?? null,
      fallbackDurationMs: this.activeFallbackDurationMs,
    });

    this.state = {
      sessionId: nextSeq,
      activeTrackId: trackId,
      status: initialStatus,
      progress: 0,
      effectiveDurationSec: resolved.durationSec,
      hasAuthoritativeDuration: resolved.isAuthoritative,
    };
    this.emit();
    return nextSeq;
  }

  /**
   * Records a real duration measurement (from loadedmetadata, durationchange, or AudioBuffer decode)
   * and immediately recalibrates progress against the authoritative duration.
   */
  recordDuration(
    sessionId: number,
    rawDurationSec: number,
    opts?: { source?: 'media' | 'decoded'; currentTimeSec?: number; ended?: boolean }
  ): boolean {
    if (sessionId !== this.state.sessionId || !this.state.activeTrackId) return false;
    if (!isValidAudioDuration(rawDurationSec)) return false;

    const trackId = this.state.activeTrackId;
    if (opts?.source === 'decoded') {
      this.decodedDurationsByTrack.set(trackId, rawDurationSec);
    } else {
      this.realDurationsByTrack.set(trackId, rawDurationSec);
    }

    const resolved = resolveAuthoritativeDurationSec({
      decodedDurationSec: this.decodedDurationsByTrack.get(trackId) ?? null,
      mediaDurationSec: this.realDurationsByTrack.get(trackId) ?? null,
      fallbackDurationMs: this.activeFallbackDurationMs,
    });

    this.state.effectiveDurationSec = resolved.durationSec;
    this.state.hasAuthoritativeDuration = resolved.isAuthoritative;

    if (typeof opts?.currentTimeSec === 'number' || opts?.ended) {
      this.state.progress = computeTimelineProgress({
        currentTimeSec: opts?.currentTimeSec ?? 0,
        effectiveDurationSec: this.state.effectiveDurationSec,
        ended: opts?.ended ?? this.state.status === 'ended',
      });
    }
    this.emit();
    return true;
  }

  /**
   * Starts (or restarts) the 60fps RAF loop for an active playing session.
   * Reads live `currentTime` and `duration` on every frame so even sub-second SFX stay in lockstep.
   */
  startLoop(
    sessionId: number,
    sample: () => { currentTimeSec: number; mediaDurationSec: number; paused: boolean; ended: boolean }
  ): void {
    if (sessionId !== this.state.sessionId || !this.state.activeTrackId) return;
    this.cancelLoop();
    this.state.status = 'playing';

    const updateOnce = () => {
      if (sessionId !== this.state.sessionId || !this.state.activeTrackId) {
        this.cancelLoop();
        return false;
      }
      const snap = sample();
      if (isValidAudioDuration(snap.mediaDurationSec)) {
        const trackId = this.state.activeTrackId;
        this.realDurationsByTrack.set(trackId, snap.mediaDurationSec);
        const resolved = resolveAuthoritativeDurationSec({
          decodedDurationSec: this.decodedDurationsByTrack.get(trackId) ?? null,
          mediaDurationSec: snap.mediaDurationSec,
          fallbackDurationMs: this.activeFallbackDurationMs,
        });
        this.state.effectiveDurationSec = resolved.durationSec;
        this.state.hasAuthoritativeDuration = resolved.isAuthoritative;
      }

      if (snap.ended) {
        this.state.progress = 1;
        this.state.status = 'ended';
        this.cancelLoop();
        this.emit();
        return false;
      }

      this.state.progress = computeTimelineProgress({
        currentTimeSec: snap.currentTimeSec,
        effectiveDurationSec: this.state.effectiveDurationSec,
        ended: false,
      });
      this.emit();

      if (snap.paused) {
        this.cancelLoop();
        return false;
      }
      return true;
    };

    const tick = () => {
      this.rafId = null;
      if (updateOnce()) {
        this.rafId = this.raf.requestFrame(tick);
      }
    };

    if (updateOnce()) {
      this.rafId = this.raf.requestFrame(tick);
    }
  }

  /** Pauses the active session, cancelling its RAF loop while preserving the paused progress. */
  pause(sessionId: number, currentTimeSec?: number): boolean {
    if (sessionId !== this.state.sessionId || !this.state.activeTrackId) return false;
    this.cancelLoop();
    this.state.status = 'paused';
    if (typeof currentTimeSec === 'number') {
      this.state.progress = computeTimelineProgress({
        currentTimeSec,
        effectiveDurationSec: this.state.effectiveDurationSec,
        ended: false,
      });
    }
    this.emit();
    return true;
  }

  /** Marks the active session ended, cancels RAF, records any final duration, and snaps progress to 1. */
  end(sessionId: number, finalDurationSec?: number): boolean {
    if (sessionId !== this.state.sessionId || !this.state.activeTrackId) return false;
    this.cancelLoop();
    if (isValidAudioDuration(finalDurationSec)) {
      this.realDurationsByTrack.set(this.state.activeTrackId, finalDurationSec);
      const resolved = resolveAuthoritativeDurationSec({
        decodedDurationSec: this.decodedDurationsByTrack.get(this.state.activeTrackId) ?? null,
        mediaDurationSec: finalDurationSec,
        fallbackDurationMs: this.activeFallbackDurationMs,
      });
      this.state.effectiveDurationSec = resolved.durationSec;
      this.state.hasAuthoritativeDuration = resolved.isAuthoritative;
    }
    this.state.status = 'ended';
    this.state.progress = 1;
    this.emit();
    return true;
  }

  /** Seeks the active session to a normalized [0, 1] ratio, returning the clamped timestamp in seconds. */
  seekToRatio(ratio: number): { targetSec: number; progress: number } | null {
    if (!this.state.activeTrackId) return null;
    const targetSec = computeSeekTimeSec(ratio, this.state.effectiveDurationSec);
    if (targetSec === null) return null;
    const progress = computeTimelineProgress({
      currentTimeSec: targetSec,
      effectiveDurationSec: this.state.effectiveDurationSec,
      ended: false,
    });
    this.state.progress = progress;
    if (this.state.status === 'ended') {
      this.state.status = 'paused';
    }
    this.emit();
    return { targetSec, progress };
  }

  /** Stops playback completely and resets active state (preserving measured real durations cache). */
  reset(): number {
    this.cancelLoop();
    const nextSeq = this.state.sessionId + 1;
    this.activeFallbackDurationMs = null;
    this.state = {
      sessionId: nextSeq,
      activeTrackId: null,
      status: 'idle',
      progress: 0,
      effectiveDurationSec: null,
      hasAuthoritativeDuration: false,
    };
    this.emit();
    return nextSeq;
  }

  forgetTrack(trackId: string): void {
    this.realDurationsByTrack.delete(trackId);
    this.decodedDurationsByTrack.delete(trackId);
  }
}
