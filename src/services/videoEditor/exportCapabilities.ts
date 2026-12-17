import type { SupportedFcpxmlFps } from './fcpxmlExporter';

export type ExportResolutionPreset = '1080p' | '720p';
export type ExportContainerFormat = 'mp4' | 'webm';

export interface VideoEncoderProbeLike {
  isConfigSupported(config: VideoEncoderConfig): Promise<{ supported?: boolean }>;
}

export interface AudioEncoderProbeLike {
  isConfigSupported(config: AudioEncoderConfig): Promise<{ supported?: boolean }>;
}

export interface DetectExportCapabilitiesOptions {
  width?: number;
  height?: number;
  fps?: SupportedFcpxmlFps;
  resolution?: ExportResolutionPreset;
  videoEncoder?: VideoEncoderProbeLike | null;
  audioEncoder?: AudioEncoderProbeLike | null;
}

export interface ExportCapabilities {
  canExportVideo: boolean;
  reason?: string;
  container: ExportContainerFormat;
  mimeType: string;
  fileExtension: 'mp4' | 'webm';
  width: number;
  height: number;
  videoCodec: 'avc' | 'vp9';
  videoCodecString: string;
  audioCodec: 'aac' | 'opus';
  audioCodecString: string;
  videoBitrate: number;
  audioBitrate: number;
}

export const VIDEO_BITRATE_BY_PRESET: Record<ExportResolutionPreset, number> = {
  '1080p': 9_000_000,
  '720p': 5_000_000,
};

const MAX_SHORT_SIDE_BY_PRESET: Record<ExportResolutionPreset, number> = {
  '1080p': 1080,
  '720p': 720,
};

const AVC_CANDIDATES = [
  'avc1.640028', // H.264 High Profile L4.0
  'avc1.4d002a', // H.264 Main Profile L4.2
  'avc1.42001f', // H.264 Baseline Profile L3.1
] as const;

const VP9_CANDIDATE = 'vp09.00.10.08';
const AAC_CANDIDATE = 'mp4a.40.2';
const OPUS_CANDIDATE = 'opus';

export function toEvenDimension(value: number, min = 2): number {
  const safe = Math.max(min, Math.round(Number.isFinite(value) ? value : min));
  const even = safe - (safe % 2);
  return Math.max(min, even);
}

/**
 * Computes valid even output dimensions (`width % 2 === 0 && height % 2 === 0`)
 * preserving the source aspect ratio (9:16 vertical, 16:9 horizontal, 4:5, 1:1, etc.)
 * and clamping the short side to the selected preset (`1080` or `720`).
 */
export function computeEvenExportDimensions(
  srcWidth: number,
  srcHeight: number,
  resolution: ExportResolutionPreset = '1080p'
): { width: number; height: number } {
  const safeW = Math.max(2, Number.isFinite(srcWidth) && srcWidth > 0 ? srcWidth : 1080);
  const safeH = Math.max(2, Number.isFinite(srcHeight) && srcHeight > 0 ? srcHeight : 1920);
  const maxShortSide = MAX_SHORT_SIDE_BY_PRESET[resolution] ?? 1080;

  const shortSide = Math.min(safeW, safeH);
  const needsDownscale = toEvenDimension(shortSide) > maxShortSide;

  if (!needsDownscale) {
    return {
      width: toEvenDimension(Math.floor(safeW)),
      height: toEvenDimension(Math.floor(safeH)),
    };
  }

  const scale = maxShortSide / shortSide;
  const rawW = safeW * scale;
  const rawH = safeH * scale;
  const roundToNearestEven = (val: number) => Math.max(2, Math.round(val / 2) * 2);

  let width = roundToNearestEven(rawW);
  let height = roundToNearestEven(rawH);

  if (Math.min(width, height) > maxShortSide) {
    if (width <= height) {
      width = toEvenDimension(maxShortSide);
      height = roundToNearestEven((width * safeH) / safeW);
    } else {
      height = toEvenDimension(maxShortSide);
      width = roundToNearestEven((height * safeW) / safeH);
    }
  }

  return { width, height };
}

async function probeVideoConfig(
  encoder: VideoEncoderProbeLike,
  config: VideoEncoderConfig
): Promise<boolean> {
  try {
    const res = await encoder.isConfigSupported(config);
    return Boolean(res?.supported);
  } catch {
    return false;
  }
}

async function probeAudioConfig(
  encoder: AudioEncoderProbeLike,
  config: AudioEncoderConfig
): Promise<boolean> {
  try {
    const res = await encoder.isConfigSupported(config);
    return Boolean(res?.supported);
  } catch {
    return false;
  }
}

/**
 * Probes WebCodecs hardware/software video & audio encoder support and negotiates
 * the cleanest universal container (`mp4` H.264+AAC on Chrome/Edge/Safari 26+,
 * automatic `webm` VP9+Opus fallback on Firefox/Linux, or clean fallback notice on legacy browsers).
 */
export async function detectExportCapabilities(
  options: DetectExportCapabilitiesOptions = {}
): Promise<ExportCapabilities> {
  const resolution = options.resolution ?? '1080p';
  const fps = options.fps ?? 30;
  const { width, height } = computeEvenExportDimensions(
    options.width ?? 1080,
    options.height ?? 1920,
    resolution
  );
  const videoBitrate = VIDEO_BITRATE_BY_PRESET[resolution] ?? 9_000_000;

  const videoEncoder =
    options.videoEncoder !== undefined
      ? options.videoEncoder
      : typeof VideoEncoder !== 'undefined'
        ? VideoEncoder
        : null;

  const audioEncoder =
    options.audioEncoder !== undefined
      ? options.audioEncoder
      : typeof AudioEncoder !== 'undefined'
        ? AudioEncoder
        : null;

  const baseUnsupported = (reason: string): ExportCapabilities => ({
    canExportVideo: false,
    reason,
    container: 'mp4',
    mimeType: 'video/mp4',
    fileExtension: 'mp4',
    width,
    height,
    videoCodec: 'avc',
    videoCodecString: AVC_CANDIDATES[0],
    audioCodec: 'aac',
    audioCodecString: AAC_CANDIDATE,
    videoBitrate,
    audioBitrate: 192_000,
  });

  if (!videoEncoder || !audioEncoder) {
    return baseUnsupported(
      'Direct GPU MP4 requires Chrome, Edge, Firefox, or Safari 26+ — use Export .FCPXML + Mastered .WAV below'
    );
  }

  let supportedAvc: string | null = null;
  for (const codecStr of AVC_CANDIDATES) {
    const ok = await probeVideoConfig(videoEncoder, {
      codec: codecStr,
      width,
      height,
      bitrate: videoBitrate,
      framerate: fps,
    });
    if (ok) {
      supportedAvc = codecStr;
      break;
    }
  }

  const vp9Supported = await probeVideoConfig(videoEncoder, {
    codec: VP9_CANDIDATE,
    width,
    height,
    bitrate: videoBitrate,
    framerate: fps,
  });

  if (!supportedAvc && !vp9Supported) {
    return baseUnsupported(
      'No supported WebCodecs video encoder (H.264 or VP9) was detected — use Export .FCPXML + Mastered .WAV below'
    );
  }

  const aacSupported = await probeAudioConfig(audioEncoder, {
    codec: AAC_CANDIDATE,
    sampleRate: 48_000,
    numberOfChannels: 2,
    bitrate: 192_000,
  });

  const opusSupported = await probeAudioConfig(audioEncoder, {
    codec: OPUS_CANDIDATE,
    sampleRate: 48_000,
    numberOfChannels: 2,
    bitrate: 160_000,
  });

  if (!aacSupported && !opusSupported) {
    return baseUnsupported(
      'No supported WebCodecs audio encoder (AAC or Opus) was detected — use Export .FCPXML + Mastered .WAV below'
    );
  }

  if (aacSupported) {
    const videoCodec: 'avc' | 'vp9' = supportedAvc ? 'avc' : 'vp9';
    const videoCodecString = supportedAvc ?? VP9_CANDIDATE;
    return {
      canExportVideo: true,
      container: 'mp4',
      mimeType: 'video/mp4',
      fileExtension: 'mp4',
      width,
      height,
      videoCodec,
      videoCodecString,
      audioCodec: 'aac',
      audioCodecString: AAC_CANDIDATE,
      videoBitrate,
      audioBitrate: 192_000,
    };
  }

  if (vp9Supported && opusSupported) {
    return {
      canExportVideo: true,
      container: 'webm',
      mimeType: 'video/webm',
      fileExtension: 'webm',
      width,
      height,
      videoCodec: 'vp9',
      videoCodecString: VP9_CANDIDATE,
      audioCodec: 'opus',
      audioCodecString: OPUS_CANDIDATE,
      videoBitrate,
      audioBitrate: 160_000,
    };
  }

  return {
    canExportVideo: true,
    container: 'mp4',
    mimeType: 'video/mp4',
    fileExtension: 'mp4',
    width,
    height,
    videoCodec: 'avc',
    videoCodecString: supportedAvc!,
    audioCodec: 'opus',
    audioCodecString: OPUS_CANDIDATE,
    videoBitrate,
    audioBitrate: 160_000,
  };
}
