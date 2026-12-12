import test from 'node:test';
import assert from 'node:assert/strict';
import {
  detectCaptureDevice,
  formatCaptureDeviceLabel,
  normalizeCaptureDevice,
  resolveActiveCaptureDevice,
} from './deviceUtils';

test('detectCaptureDevice accurately classifies iPhone, Phone, iPad, Tablet, Laptop, and Desktop', () => {
  // iPhone Safari
  assert.equal(
    detectCaptureDevice({
      userAgent:
        'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1',
      platform: 'iPhone',
      maxTouchPoints: 5,
      screenWidth: 393,
      screenHeight: 852,
    }),
    'iphone'
  );

  // Android Phone
  assert.equal(
    detectCaptureDevice({
      userAgent:
        'Mozilla/5.0 (Linux; Android 14; Pixel 8 Pro) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36',
      platform: 'Linux armv8l',
      maxTouchPoints: 5,
      screenWidth: 412,
      screenHeight: 915,
    }),
    'phone'
  );

  // iPadOS reporting MacIntel with touch points
  assert.equal(
    detectCaptureDevice({
      userAgent:
        'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.6 Safari/605.1.15',
      platform: 'MacIntel',
      maxTouchPoints: 5,
      screenWidth: 1024,
      screenHeight: 1366,
    }),
    'ipad'
  );

  // Android Tablet (no Mobile token)
  assert.equal(
    detectCaptureDevice({
      userAgent:
        'Mozilla/5.0 (Linux; Android 14; SM-X910) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
      platform: 'Linux armv8l',
      maxTouchPoints: 5,
      screenWidth: 1280,
      screenHeight: 800,
    }),
    'tablet'
  );

  // MacBook Pro 14"/16" Laptop (logical CSS width 1512x982)
  assert.equal(
    detectCaptureDevice({
      userAgent:
        'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
      platform: 'MacIntel',
      maxTouchPoints: 0,
      screenWidth: 1512,
      screenHeight: 982,
    }),
    'laptop'
  );

  // Desktop workstation with 2560x1440 monitor
  assert.equal(
    detectCaptureDevice({
      userAgent:
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
      platform: 'Win32',
      maxTouchPoints: 0,
      screenWidth: 2560,
      screenHeight: 1440,
    }),
    'desktop'
  );

  // Chromebook
  assert.equal(
    detectCaptureDevice({
      userAgent:
        'Mozilla/5.0 (X11; CrOS x86_64 14541.0.0) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
      platform: 'Linux x86_64',
      maxTouchPoints: 0,
      screenWidth: 1920,
      screenHeight: 1080,
    }),
    'laptop'
  );
});

test('resolveActiveCaptureDevice respects manual per-device override and falls back to auto detection', () => {
  const desktopEnv = {
    userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)',
    platform: 'Win32',
    maxTouchPoints: 0,
    screenWidth: 2560,
    screenHeight: 1440,
  };
  assert.equal(resolveActiveCaptureDevice('auto', desktopEnv), 'desktop');
  assert.equal(resolveActiveCaptureDevice('laptop', desktopEnv), 'laptop');
  assert.equal(resolveActiveCaptureDevice('iphone', desktopEnv), 'iphone');
});

test('normalizeCaptureDevice and formatCaptureDeviceLabel handle valid and invalid inputs safely', () => {
  assert.equal(normalizeCaptureDevice('iPhone'), 'iphone');
  assert.equal(normalizeCaptureDevice('desktop'), 'desktop');
  assert.equal(normalizeCaptureDevice('smart-fridge'), undefined);
  assert.equal(normalizeCaptureDevice(null), undefined);

  assert.equal(formatCaptureDeviceLabel('iphone'), 'iPhone');
  assert.equal(formatCaptureDeviceLabel('phone'), 'Phone');
  assert.equal(formatCaptureDeviceLabel('laptop'), 'Laptop');
  assert.equal(formatCaptureDeviceLabel('desktop'), 'Desktop');
  assert.equal(formatCaptureDeviceLabel('unknown'), '');
  assert.equal(formatCaptureDeviceLabel(undefined), '');
});
