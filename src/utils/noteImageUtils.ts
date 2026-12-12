import type { IdeaNoteImageAttachment } from '../types/script';
import { aiFetch } from './aiClientUtils';
import { sanitizeNoteImageUrl } from './notesUtils';

export const NOTE_IMAGE_MAX_EDGE_PX = 1600;
export const NOTE_IMAGE_PASSTHROUGH_MAX_BYTES = 400 * 1024; // 400 KB
export const NOTE_IMAGE_MAX_UPLOAD_BYTES = 15 * 1024 * 1024; // 15 MB
export const NOTE_IMAGE_QUALITY = 0.82;

export interface CompressedNoteImageResult {
  blob: Blob;
  mimeType: string;
  width?: number;
  height?: number;
}

const IMAGE_EXT_TO_MIME: Record<string, string> = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  gif: 'image/gif',
  avif: 'image/avif',
  heic: 'image/heic',
  heif: 'image/heif',
};

/**
 * Resolves a safe image MIME type from a File's reported type or filename extension.
 */
export function resolveImageFileMimeType(file: Pick<File, 'type' | 'name'>): string | null {
  const rawType = String(file.type || '')
    .split(';')[0]
    .trim()
    .toLowerCase();
  if (rawType === 'image/jpg') return 'image/jpeg';
  if (rawType.startsWith('image/')) return rawType;

  const extMatch = /\.([a-z0-9]{2,5})$/i.exec(file.name || '');
  if (extMatch) {
    const mapped = IMAGE_EXT_TO_MIME[extMatch[1].toLowerCase()];
    if (mapped) return mapped;
  }
  return null;
}

/**
 * Computes scaled dimensions preserving aspect ratio so the longest edge stays <= maxEdge.
 */
export function computeScaledImageDimensions(
  width: number,
  height: number,
  maxEdge: number = NOTE_IMAGE_MAX_EDGE_PX
): { width: number; height: number; resized: boolean } {
  const safeW = Math.max(1, Math.round(width));
  const safeH = Math.max(1, Math.round(height));
  const longest = Math.max(safeW, safeH);
  if (longest <= maxEdge) {
    return { width: safeW, height: safeH, resized: false };
  }
  const scale = maxEdge / longest;
  return {
    width: Math.max(1, Math.round(safeW * scale)),
    height: Math.max(1, Math.round(safeH * scale)),
    resized: true,
  };
}

function loadImageElementFromBlob(blob: Blob): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const objectUrl = URL.createObjectURL(blob);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(objectUrl);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error('Could not decode image in browser.'));
    };
    img.src = objectUrl;
  });
}

function canvasToBlob(
  canvas: HTMLCanvasElement,
  mimeType: string,
  quality: number
): Promise<Blob | null> {
  return new Promise((resolve) => {
    try {
      canvas.toBlob((result) => resolve(result), mimeType, quality);
    } catch {
      resolve(null);
    }
  });
}

/**
 * Lightly compresses a Quick Note image client-side (max 1600px longest edge,
 * JPEG/WebP quality ~0.82) so mobile uploads are fast and lightweight.
 * Falls back gracefully to the original file if already <400KB (and <=1600px)
 * or if the browser cannot decode the format into a canvas.
 */
export async function compressNoteImage(file: File): Promise<CompressedNoteImageResult> {
  const detectedMime = resolveImageFileMimeType(file);
  if (!detectedMime) {
    throw new Error('Please choose an image file (JPG, PNG, WebP, or screenshot).');
  }
  if (file.size <= 0) {
    throw new Error('Selected image file is empty.');
  }
  if (file.size > NOTE_IMAGE_MAX_UPLOAD_BYTES) {
    throw new Error('Image is larger than 15 MB. Please choose a smaller photo.');
  }

  // Animated GIFs or non-DOM test environments pass through safely
  if (detectedMime === 'image/gif' || typeof document === 'undefined' || typeof Image === 'undefined') {
    return { blob: file, mimeType: detectedMime };
  }

  try {
    const img = await loadImageElementFromBlob(file);
    const naturalW = img.naturalWidth || img.width || 0;
    const naturalH = img.naturalHeight || img.height || 0;
    if (naturalW <= 0 || naturalH <= 0) {
      return { blob: file, mimeType: detectedMime };
    }

    const { width, height, resized } = computeScaledImageDimensions(
      naturalW,
      naturalH,
      NOTE_IMAGE_MAX_EDGE_PX
    );

    const alreadyCompact =
      !resized &&
      file.size <= NOTE_IMAGE_PASSTHROUGH_MAX_BYTES &&
      (detectedMime === 'image/jpeg' ||
        detectedMime === 'image/webp' ||
        detectedMime === 'image/png');

    if (alreadyCompact) {
      return {
        blob: file,
        mimeType: detectedMime,
        width: naturalW,
        height: naturalH,
      };
    }

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      return { blob: file, mimeType: detectedMime, width: naturalW, height: naturalH };
    }

    // Use high-quality downscaling
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, 0, 0, width, height);

    // Prefer WebP when supported and smaller; fall back to JPEG
    let outputBlob = await canvasToBlob(canvas, 'image/webp', NOTE_IMAGE_QUALITY);
    let outputMime = 'image/webp';

    if (!outputBlob || outputBlob.type !== 'image/webp') {
      outputBlob = await canvasToBlob(canvas, 'image/jpeg', NOTE_IMAGE_QUALITY);
      outputMime = 'image/jpeg';
    }

    if (!outputBlob || outputBlob.size <= 0) {
      return { blob: file, mimeType: detectedMime, width: naturalW, height: naturalH };
    }

    // If re-encoding wasn't resized and somehow grew larger than original, keep original
    if (!resized && outputBlob.size >= file.size && detectedMime !== 'image/heic' && detectedMime !== 'image/heif') {
      return {
        blob: file,
        mimeType: detectedMime,
        width: naturalW,
        height: naturalH,
      };
    }

    return {
      blob: outputBlob,
      mimeType: outputMime,
      width,
      height,
    };
  } catch {
    // Graceful fallback to original file if browser cannot decode into canvas
    return {
      blob: file,
      mimeType: detectedMime,
    };
  }
}

/**
 * Compresses and uploads a Quick Note photo through the authenticated Cloudflare R2 bridge,
 * returning lightweight R2 URL + metadata (never raw base64).
 */
export async function uploadQuickNoteImage(
  file: File,
  options?: { signal?: AbortSignal }
): Promise<IdeaNoteImageAttachment> {
  const compressed = await compressNoteImage(file);
  if (compressed.blob.size > NOTE_IMAGE_MAX_UPLOAD_BYTES) {
    throw new Error('Compressed image still exceeds 15 MB. Please try a smaller photo.');
  }

  const response = await aiFetch('/api/notes/upload-image', {
    method: 'POST',
    headers: {
      'Content-Type': compressed.mimeType,
      ...(compressed.width ? { 'X-Image-Width': String(compressed.width) } : {}),
      ...(compressed.height ? { 'X-Image-Height': String(compressed.height) } : {}),
    },
    body: compressed.blob,
    signal: options?.signal,
  });

  const payload = (await response.json().catch(() => ({}))) as {
    ok?: boolean;
    url?: string;
    mimeType?: string;
    error?: string;
  };

  if (!response.ok) {
    throw new Error(
      payload?.error || `Image upload failed (HTTP ${response.status}). Tap Retry to try again.`
    );
  }

  const safeUrl = sanitizeNoteImageUrl(payload?.url);
  if (!safeUrl) {
    throw new Error('Upload succeeded without a valid media URL. Please retry.');
  }

  return {
    url: safeUrl,
    ...(compressed.width ? { width: compressed.width } : {}),
    ...(compressed.height ? { height: compressed.height } : {}),
    mimeType: payload?.mimeType || compressed.mimeType,
    createdAt: new Date().toISOString(),
  };
}
