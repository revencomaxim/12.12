/**
 * Shared browser media memory helpers designed to prevent iOS Safari Jetsam
 * (OOM) tab reloads while scrubbing videos and analyzing/clipping audio tracks.
 */

let sharedAudioContext: AudioContext | null = null;

function resolveAudioContextCtor(): typeof AudioContext | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as {
    AudioContext?: typeof AudioContext;
    webkitAudioContext?: typeof AudioContext;
  };
  return w.AudioContext ?? w.webkitAudioContext ?? null;
}

/**
 * Returns ONE lazy module-level singleton AudioContext so waveform decoding
 * and `.wav` clipping never allocate/leak fresh hardware AudioContext instances
 * per track on desktop or iOS Safari.
 */
export function getSharedAudioContext(
  ctorOverride?: typeof AudioContext | null
): AudioContext | null {
  const AudioCtx = ctorOverride !== undefined ? ctorOverride : resolveAudioContextCtor();
  if (!AudioCtx) return null;

  if (sharedAudioContext && sharedAudioContext.state !== 'closed') {
    if (sharedAudioContext.state === 'suspended' && typeof sharedAudioContext.resume === 'function') {
      void sharedAudioContext.resume().catch(() => undefined);
    }
    return sharedAudioContext;
  }

  try {
    sharedAudioContext = new AudioCtx();
    return sharedAudioContext;
  } catch {
    return null;
  }
}

/** Test-only helper to clear the cached singleton between unit tests. */
export function resetSharedAudioContextForTest(): void {
  sharedAudioContext = null;
}

/**
 * Cleanly releases native HTMLMediaElement (<video> / <audio>) hardware decoder
 * buffers so iOS Safari does not accumulate decoded video memory while browsing
 * dozens of Reels or opening/closing Video Details modals.
 */
export function releaseMediaElement(el: HTMLMediaElement | null | undefined): void {
  if (!el) return;
  try {
    el.pause();
  } catch {
    // Ignore pause errors on detached elements
  }
  try {
    el.removeAttribute('src');
    if (typeof el.load === 'function') {
      el.load();
    }
  } catch {
    // Ignore hardware decoder cleanup edge cases
  }
}
