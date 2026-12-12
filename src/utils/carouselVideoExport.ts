import { ColorDnaProfile, applyFilmEmulationToCanvas } from './colorLutUtils';

export interface ReelSlideFrame {
  dataUrl: string;
  durationSec?: number;
}

export interface CarouselReelExportOptions {
  slides: ReelSlideFrame[];
  width?: number;
  height?: number;
  fps?: number;
  slideDurationSec?: number;
  transitionType?: 'crossfade' | 'slide' | 'zoom';
  filmDna?: ColorDnaProfile | null;
  audioBlob?: Blob | null;
  onProgress?: (pct: number) => void;
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Could not decode slide image for Reel export.'));
    img.src = src;
  });
}

/**
 * Renders an array of Carousel Slide data URLs into an animated 9:16 Reel video (WebM)
 * with smooth Ken Burns zoom/pan, cinematic transitions, optional Film Emulation grade,
 * and optional synchronized Sound Lab audio track.
 */
export async function exportCarouselSlidesToReelVideo(
  options: CarouselReelExportOptions
): Promise<{ blob: Blob; mimeType: string; extension: string }> {
  const {
    slides,
    width = 720,
    height = 1280,
    fps = 24,
    slideDurationSec = 2.6,
    transitionType = 'crossfade',
    filmDna = null,
    audioBlob = null,
    onProgress,
  } = options;

  if (!slides.length) {
    throw new Error('Add at least one slide before exporting a Reel video.');
  }
  if (typeof MediaRecorder === 'undefined') {
    throw new Error('This browser does not support in-browser video recording.');
  }

  const images = await Promise.all(slides.map((s) => loadImage(s.dataUrl)));

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D context unavailable.');

  const videoStream = canvas.captureStream(fps);
  let audioCtx: AudioContext | null = null;
  let audioSource: AudioBufferSourceNode | null = null;

  // Optional Sound Lab WAV track muxed into the Reel stream
  if (audioBlob) {
    try {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (AudioCtx) {
        audioCtx = new AudioCtx();
        const arrayBuf = await audioBlob.arrayBuffer();
        const decoded = await audioCtx.decodeAudioData(arrayBuf);
        const dest = audioCtx.createMediaStreamDestination();
        audioSource = audioCtx.createBufferSource();
        audioSource.buffer = decoded;
        audioSource.loop = true;
        audioSource.connect(dest);
        dest.stream.getAudioTracks().forEach((t) => videoStream.addTrack(t));
      }
    } catch {
      // Proceed silently without audio if decode fails
    }
  }

  const preferredMimes = [
    'video/webm;codecs=vp9,opus',
    'video/webm;codecs=vp8,opus',
    'video/webm;codecs=vp9',
    'video/webm',
  ];
  const mimeType =
    preferredMimes.find((m) => MediaRecorder.isTypeSupported(m)) || 'video/webm';

  const recorder = new MediaRecorder(videoStream, {
    mimeType,
    videoBitsPerSecond: 4_500_000,
  });

  const chunks: BlobPart[] = [];
  recorder.ondataavailable = (ev) => {
    if (ev.data && ev.data.size > 0) chunks.push(ev.data);
  };

  const recordingDone = new Promise<Blob>((resolve, reject) => {
    recorder.onstop = () => resolve(new Blob(chunks, { type: mimeType }));
    recorder.onerror = () => reject(new Error('Video recording encountered an error.'));
  });

  const drawCoverSlide = (
    img: HTMLImageElement,
    zoom: number,
    panX: number,
    alpha: number,
    offsetX = 0
  ) => {
    ctx.save();
    ctx.globalAlpha = alpha;
    // Ambient blurred cinema backdrop for 4:5 carousel slides inside 9:16 vertical Reel frame
    ctx.fillStyle = '#05080A';
    ctx.fillRect(offsetX, 0, width, height);

    const imgRatio = img.width / Math.max(1, img.height);
    const frameRatio = width / height;
    let bgW = width;
    let bgH = height;
    if (imgRatio > frameRatio) {
      bgH = height;
      bgW = height * imgRatio;
    } else {
      bgW = width;
      bgH = width / imgRatio;
    }
    ctx.save();
    ctx.filter = 'blur(26px) brightness(0.45)';
    ctx.drawImage(
      img,
      offsetX + (width - bgW * 1.1) / 2,
      (height - bgH * 1.1) / 2,
      bgW * 1.1,
      bgH * 1.1
    );
    ctx.restore();

    // Crisp hero slide centered with Ken Burns slow push-in
    const fitScale = Math.min((width * 0.94) / img.width, (height * 0.86) / img.height) * zoom;
    const drawW = img.width * fitScale;
    const drawH = img.height * fitScale;
    const dx = offsetX + (width - drawW) / 2 + panX;
    const dy = (height - drawH) / 2;

    ctx.shadowColor = 'rgba(0,0,0,0.6)';
    ctx.shadowBlur = 32;
    ctx.drawImage(img, dx, dy, drawW, drawH);
    ctx.restore();
  };

  recorder.start(250);
  if (audioSource) audioSource.start(0);

  const transitionSec = 0.45;
  const totalFramesPerSlide = Math.max(12, Math.round(slideDurationSec * fps));
  const totalFrames = totalFramesPerSlide * images.length;
  const frameIntervalMs = Math.round(1000 / fps);

  let rendered = 0;
  for (let sIdx = 0; sIdx < images.length; sIdx++) {
    const img = images[sIdx];
    const nextImg = images[sIdx + 1] || null;
    const transFrames = Math.min(Math.round(transitionSec * fps), Math.floor(totalFramesPerSlide / 3));

    for (let f = 0; f < totalFramesPerSlide; f++) {
      const progress = f / Math.max(1, totalFramesPerSlide - 1);
      const zoom = 1.0 + progress * 0.065;
      const panX = (sIdx % 2 === 0 ? 1 : -1) * (progress - 0.5) * 18;

      ctx.fillStyle = '#05080A';
      ctx.fillRect(0, 0, width, height);

      const inTransition = nextImg && f >= totalFramesPerSlide - transFrames;
      if (inTransition && nextImg) {
        const t = (f - (totalFramesPerSlide - transFrames)) / Math.max(1, transFrames);
        const eased = t * t * (3 - 2 * t);
        if (transitionType === 'slide') {
          drawCoverSlide(img, zoom, panX, 1, -eased * width);
          drawCoverSlide(nextImg, 1.0, 0, 1, (1 - eased) * width);
        } else if (transitionType === 'zoom') {
          drawCoverSlide(img, zoom + eased * 0.14, panX, 1 - eased, 0);
          drawCoverSlide(nextImg, 0.94 + eased * 0.06, 0, eased, 0);
        } else {
          drawCoverSlide(img, zoom, panX, 1 - eased, 0);
          drawCoverSlide(nextImg, 1.0, 0, eased, 0);
        }
      } else {
        drawCoverSlide(img, zoom, panX, 1, 0);
      }

      if (filmDna) {
        applyFilmEmulationToCanvas(ctx, width, height, filmDna, 0.45);
      }

      rendered += 1;
      if (onProgress && rendered % 4 === 0) {
        onProgress(Math.min(99, Math.round((rendered / totalFrames) * 100)));
      }
      await new Promise((r) => window.setTimeout(r, frameIntervalMs));
    }
  }

  if (audioSource) {
    try {
      audioSource.stop();
    } catch {
      // ignore
    }
  }
  recorder.stop();
  const blob = await recordingDone;
  if (audioCtx) {
    audioCtx.close().catch(() => {});
  }
  if (onProgress) onProgress(100);

  return {
    blob,
    mimeType,
    extension: 'webm',
  };
}
