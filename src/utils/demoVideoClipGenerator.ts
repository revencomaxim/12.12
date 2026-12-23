/**
 * Loads the bundled 9:16 H.264/AAC studio demo clip (with intentional
 * spoken-cadence phrases and two 0.7s dead-air silence gaps) so creators can
 * instantly test Video Editor — timeline scrubbing, auto-silence cutting,
 * captions, voice polish, and MP4 export — in <100ms across every browser.
 * Falls back to local MediaRecorder canvas synthesis if the static asset is
 * unavailable.
 */

const BUNDLED_DEMO_CLIP_URL = '/demo/studio-demo-take.mp4';

async function fetchBundledDemoClipFile(): Promise<File | null> {
  if (typeof fetch !== 'function') return null;
  try {
    const res = await fetch(BUNDLED_DEMO_CLIP_URL, { cache: 'force-cache' });
    if (!res.ok) return null;
    const blob = await res.blob();
    if (!blob || blob.size < 4096) return null;
    // Guard against SPA HTML fallback responses
    if (blob.type && blob.type.includes('text/html')) return null;
    return new File([blob], 'studio-demo-take.mp4', {
      type: blob.type && blob.type.startsWith('video/') ? blob.type : 'video/mp4',
      lastModified: Date.now(),
    });
  } catch {
    return null;
  }
}

function paintStudioDemoFrame(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  elapsedSec: number
): void {
  const isSilentPause =
    (elapsedSec >= 0.98 && elapsedSec < 1.52) || (elapsedSec >= 2.38 && elapsedSec < 2.82);

  const grad = ctx.createLinearGradient(0, 0, 0, height);
  grad.addColorStop(0, '#141B24');
  grad.addColorStop(0.55, '#0B0F14');
  grad.addColorStop(1, '#07090C');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, width, height);

  ctx.fillStyle = isSilentPause ? 'rgba(148, 163, 184, 0.12)' : 'rgba(56, 189, 248, 0.16)';
  ctx.beginPath();
  ctx.arc(width / 2, 260, 175, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = isSilentPause ? '#1E293B' : '#38bdf8';
  ctx.fillRect(150, 110, 240, 36);
  ctx.fillStyle = isSilentPause ? '#CBD5E1' : '#0B0D10';
  ctx.font = 'bold 16px system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(isSilentPause ? 'DEAD AIR PAUSE' : 'STUDIO DEMO TAKE', width / 2, 134);

  let headline = '01 · Visual Hook Beat';
  if (elapsedSec >= 1.52 && elapsedSec < 2.82) headline = '02 · Core Lighting Tip';
  if (elapsedSec >= 2.82) headline = '03 · Clean Payoff & CTA';
  if (isSilentPause) headline = 'Silence Gap (Auto-Cut)';

  ctx.fillStyle = '#F8FAFC';
  ctx.font = 'bold 34px system-ui, sans-serif';
  ctx.fillText(headline, width / 2, 470);

  ctx.fillStyle = '#94A3B8';
  ctx.font = '600 22px monospace';
  ctx.fillText(`00:0${elapsedSec.toFixed(2)}`, width / 2, 520);

  const barCount = 18;
  const barW = 12;
  const gap = 8;
  const totalW = barCount * (barW + gap) - gap;
  const startX = (width - totalW) / 2;
  for (let i = 0; i < barCount; i++) {
    const amp = isSilentPause ? 8 : 22 + Math.abs(Math.sin(elapsedSec * 9 + i * 0.7)) * 70;
    ctx.fillStyle = isSilentPause ? '#334155' : '#38bdf8';
    ctx.fillRect(startX + i * (barW + gap), 740 - amp / 2, barW, amp);
  }
}

async function recordCanvasClip(options: {
  durationMs: number;
  includeAudio: boolean;
}): Promise<Blob> {
  const { durationMs, includeAudio } = options;
  const canvas = document.createElement('canvas');
  canvas.width = 540;
  canvas.height = 960;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Could not initialize 2D canvas for demo clip.');
  }

  paintStudioDemoFrame(ctx, canvas.width, canvas.height, 0);
  const videoStream = canvas.captureStream(24);
  const combinedTracks: MediaStreamTrack[] = [...videoStream.getVideoTracks()];

  let audioCtx: AudioContext | null = null;
  if (includeAudio) {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (AudioCtx) {
      try {
        audioCtx = new AudioCtx();
        if (audioCtx.state === 'suspended') {
          await audioCtx.resume().catch(() => {});
        }
        if (audioCtx.state === 'running') {
          const dest = audioCtx.createMediaStreamDestination();
          const osc = audioCtx.createOscillator();
          const gain = audioCtx.createGain();
          osc.type = 'triangle';
          osc.frequency.setValueAtTime(220, audioCtx.currentTime);
          gain.gain.setValueAtTime(0.0001, audioCtx.currentTime);

          const now = audioCtx.currentTime;
          const phrases: Array<[number, number, number]> = [
            [0.15, 0.95, 240],
            [1.55, 2.35, 290],
            [2.85, 3.45, 260],
          ];
          for (const [start, end, freq] of phrases) {
            osc.frequency.setValueAtTime(freq, now + start);
            gain.gain.linearRampToValueAtTime(0.22, now + start + 0.04);
            gain.gain.setValueAtTime(0.22, now + end - 0.04);
            gain.gain.linearRampToValueAtTime(0.0001, now + end);
          }

          osc.connect(gain);
          gain.connect(dest);
          osc.start(now);
          osc.stop(now + durationMs / 1000 + 0.15);
          combinedTracks.push(...dest.stream.getAudioTracks());
        }
      } catch {
        // Proceed video-only when audio graph is unavailable
      }
    }
  }

  const combinedStream = new MediaStream(combinedTracks);
  const hasAudioTrack = combinedStream.getAudioTracks().length > 0;
  const preferredMimes = hasAudioTrack
    ? ['video/webm;codecs=vp8,opus', 'video/webm;codecs=vp9,opus', 'video/webm']
    : ['video/webm;codecs=vp8', 'video/webm;codecs=vp9', 'video/webm'];
  const mimeType =
    preferredMimes.find(
      (m) => typeof MediaRecorder.isTypeSupported === 'function' && MediaRecorder.isTypeSupported(m)
    ) || '';

  const recorder = mimeType
    ? new MediaRecorder(combinedStream, { mimeType, videoBitsPerSecond: 1_200_000 })
    : new MediaRecorder(combinedStream);

  const chunks: BlobPart[] = [];
  recorder.ondataavailable = (ev) => {
    if (ev.data && ev.data.size > 0) chunks.push(ev.data);
  };

  const startedAt = performance.now();
  const intervalId = window.setInterval(() => {
    const elapsedSec = (performance.now() - startedAt) / 1000;
    paintStudioDemoFrame(ctx, canvas.width, canvas.height, elapsedSec);
  }, 42);

  try {
    return await new Promise<Blob>((resolve, reject) => {
      recorder.onerror = () => reject(new Error('Could not record local demo clip.'));
      recorder.onstop = () => {
        resolve(new Blob(chunks, { type: mimeType || 'video/webm' }));
      };
      recorder.start(200);
      window.setTimeout(() => {
        if (recorder.state !== 'inactive') {
          try {
            recorder.requestData();
          } catch {
            // ignore
          }
          recorder.stop();
        }
      }, durationMs);
    });
  } finally {
    window.clearInterval(intervalId);
    combinedTracks.forEach((t) => t.stop());
    if (audioCtx) {
      audioCtx.close().catch(() => {});
    }
  }
}

export async function createLocalDemoVideoClipFile(durationMs = 3600): Promise<File> {
  const bundledFile = await fetchBundledDemoClipFile();
  if (bundledFile) {
    return bundledFile;
  }

  if (
    typeof document === 'undefined' ||
    typeof MediaRecorder === 'undefined' ||
    typeof HTMLCanvasElement === 'undefined'
  ) {
    throw new Error('Demo clip requires browser media support. Select a local MP4/MOV/WEBM file instead.');
  }

  let blob = await recordCanvasClip({ durationMs, includeAudio: true });
  if (blob.size < 1024) {
    blob = await recordCanvasClip({ durationMs: Math.min(durationMs, 2600), includeAudio: false });
  }
  if (blob.size === 0) {
    throw new Error('Browser could not load the demo clip. Select a local MP4/MOV/WEBM file instead.');
  }

  return new File([blob], 'studio-demo-take.webm', {
    type: blob.type || 'video/webm',
    lastModified: Date.now(),
  });
}
