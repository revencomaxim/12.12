import type { NoteCaptureDevice } from '../types/script';

export const NOTE_CAPTURE_DEVICE_VALUES: readonly NoteCaptureDevice[] = [
  'iphone',
  'phone',
  'ipad',
  'tablet',
  'laptop',
  'desktop',
  'unknown',
] as const;

export const NOTE_CAPTURE_DEVICE_LABELS: Record<NoteCaptureDevice, string> = {
  iphone: 'iPhone',
  phone: 'Phone',
  ipad: 'iPad',
  tablet: 'Tablet',
  laptop: 'Laptop',
  desktop: 'Desktop',
  unknown: 'Unknown device',
};

export interface DeviceEnvironment {
  userAgent: string;
  platform?: string;
  maxTouchPoints?: number;
  screenWidth?: number;
  screenHeight?: number;
}

/**
 * Pure, deterministic detector that classifies the current browser environment
 * into iPhone, Phone, iPad, Tablet, Laptop, or Desktop.
 */
export function detectCaptureDevice(env: DeviceEnvironment): NoteCaptureDevice {
  const ua = (env.userAgent || '').trim();
  const platform = (env.platform || '').trim();
  const touchPoints = Number.isFinite(env.maxTouchPoints) ? Number(env.maxTouchPoints) : 0;
  const width = Number.isFinite(env.screenWidth) ? Number(env.screenWidth) : 0;
  const height = Number.isFinite(env.screenHeight) ? Number(env.screenHeight) : 0;
  const shortSide = width > 0 && height > 0 ? Math.min(width, height) : width || height;
  const longSide = width > 0 && height > 0 ? Math.max(width, height) : width || height;

  if (!ua && !platform && width === 0) {
    return 'unknown';
  }

  // 1. iPhone / iPod
  if (/\biPhone\b|\biPod\b/i.test(ua)) {
    return 'iphone';
  }

  // 2. iPad (classic UA or iPadOS 13+ reporting MacIntel with touch)
  if (/\biPad\b/i.test(ua) || (/Mac/i.test(platform) && touchPoints > 1)) {
    return 'ipad';
  }

  // 3. Non-Apple phones (Android Mobile, Windows Phone, etc.)
  if (
    (/Android/i.test(ua) && /Mobile/i.test(ua)) ||
    /Windows Phone|BlackBerry|Opera Mini|IEMobile/i.test(ua) ||
    (touchPoints > 0 && shortSide > 0 && shortSide <= 540)
  ) {
    return 'phone';
  }

  // 4. Other tablets (Android without Mobile token, Kindle Silk, PlayBook)
  if (
    /Android|Tablet|PlayBook|Silk|Kindle/i.test(ua) ||
    (touchPoints > 1 && shortSide > 540 && longSide <= 1366 && !/Windows NT|Macintosh|Linux x86_64/i.test(ua))
  ) {
    return 'tablet';
  }

  // 5. Laptops vs Desktops
  // Chromebooks are overwhelmingly laptops
  if (/CrOS/i.test(ua)) {
    return 'laptop';
  }

  // Wide external displays (> 1728 logical CSS px, e.g., 1920px+ desktop monitors / 27" iMac / ultrawide)
  if (longSide > 1728) {
    return 'desktop';
  }

  // Compact laptop displays (1280–1728 logical CSS px, e.g., 13"-16" MacBook, XPS, ThinkPad)
  // or touch-capable Windows laptops
  if (longSide > 0 && longSide <= 1728) {
    return 'laptop';
  }

  // Fallback when screen dimensions are unavailable on a desktop OS UA
  if (/Windows NT|Macintosh|Linux/i.test(ua)) {
    return 'desktop';
  }

  return 'unknown';
}

export function normalizeCaptureDevice(value: unknown): NoteCaptureDevice | undefined {
  if (typeof value !== 'string') return undefined;
  const cleaned = value.trim().toLowerCase() as NoteCaptureDevice;
  return NOTE_CAPTURE_DEVICE_VALUES.includes(cleaned) ? cleaned : undefined;
}

export const DEVICE_OVERRIDE_STORAGE_KEY = 'cutline_note_device_override_v1';

export type DeviceOverrideOption = 'auto' | 'iphone' | 'phone' | 'ipad' | 'laptop' | 'desktop';

export function readCurrentBrowserEnvironment(): DeviceEnvironment {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') {
    return { userAgent: '' };
  }
  return {
    userAgent: navigator.userAgent || '',
    platform: navigator.platform || '',
    maxTouchPoints: navigator.maxTouchPoints || 0,
    screenWidth: window.screen?.width || window.innerWidth || 0,
    screenHeight: window.screen?.height || window.innerHeight || 0,
  };
}

export function resolveActiveCaptureDevice(
  override: DeviceOverrideOption = 'auto',
  env?: DeviceEnvironment
): NoteCaptureDevice {
  if (override !== 'auto') {
    return override;
  }
  return detectCaptureDevice(env ?? readCurrentBrowserEnvironment());
}

export function formatCaptureDeviceLabel(device?: NoteCaptureDevice): string {
  if (!device || device === 'unknown') return '';
  return NOTE_CAPTURE_DEVICE_LABELS[device] || '';
}
