import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import http from 'node:http';
import {
  createVisualStudioRouter,
  normalizeArtDirectorJson,
  parseValidatedImageDataUrl,
} from '../src/routes/visualStudioRoutes.ts';
import {
  buildCanvasFilterString,
  computeLayoutSlotRects,
  renderSlideToCanvas,
} from '../src/components/visual-studio/canvasRenderer.ts';
import {
  buildBrandKitTastePack,
  createInitialSlide,
  UNIVERSAL_TASTE_PACKS,
} from '../src/components/visual-studio/tastePacks.ts';
import { getExportDimensions } from '../src/components/visual-studio/types.ts';

const VALID_TINY_JPEG_DATA_URL =
  'data:image/jpeg;base64,' + Buffer.from('fake-jpeg-binary-content-0123456789abcdef').toString('base64');

function createMockCanvasContext() {
  const calls: Array<{ op: string; args: unknown[] }> = [];
  const gradient = { addColorStop: () => {} };
  const ctx: any = {
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 1,
    lineCap: 'butt',
    lineJoin: 'miter',
    globalAlpha: 1,
    globalCompositeOperation: 'source-over',
    filter: 'none',
    font: '16px sans-serif',
    textAlign: 'left',
    textBaseline: 'alphabetic',
    shadowColor: 'transparent',
    shadowBlur: 0,
    shadowOffsetX: 0,
    shadowOffsetY: 0,
    save: () => calls.push({ op: 'save', args: [] }),
    restore: () => calls.push({ op: 'restore', args: [] }),
    beginPath: () => {},
    closePath: () => {},
    rect: () => {},
    moveTo: () => {},
    lineTo: () => {},
    quadraticCurveTo: () => {},
    bezierCurveTo: () => {},
    arc: () => {},
    clip: () => {},
    fill: () => calls.push({ op: 'fill', args: [] }),
    stroke: () => calls.push({ op: 'stroke', args: [] }),
    fillRect: (...args: unknown[]) => calls.push({ op: 'fillRect', args }),
    strokeRect: (...args: unknown[]) => calls.push({ op: 'strokeRect', args }),
    fillText: (...args: unknown[]) => calls.push({ op: 'fillText', args }),
    strokeText: (...args: unknown[]) => calls.push({ op: 'strokeText', args }),
    measureText: (t: string) => ({ width: t.length * 14 }),
    createLinearGradient: () => gradient,
    createRadialGradient: () => gradient,
    createPattern: () => ({}),
    setLineDash: () => {},
    translate: () => {},
    rotate: () => {},
    scale: () => {},
    drawImage: (...args: unknown[]) => calls.push({ op: 'drawImage', args }),
  };
  return { ctx: ctx as CanvasRenderingContext2D, calls };
}

async function startTestServer(router: express.Router): Promise<{
  server: http.Server;
  baseUrl: string;
}> {
  const app = express();
  app.use(express.json({ limit: '4mb' }));
  app.use('/api/visual-studio', router);
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address() as { port: number };
  return { server, baseUrl: `http://127.0.0.1:${addr.port}` };
}

test('Visual Studio image payload validator enforces format and size cap (413)', () => {
  const missing = parseValidatedImageDataUrl('');
  assert.equal(missing.ok, false);
  if (!missing.ok) assert.equal(missing.status, 400);

  const badMime = parseValidatedImageDataUrl('data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=');
  assert.equal(badMime.ok, false);
  if (!badMime.ok) assert.equal(badMime.status, 400);

  const oversized = parseValidatedImageDataUrl(
    'data:image/jpeg;base64,' + 'A'.repeat(1_600_000)
  );
  assert.equal(oversized.ok, false);
  if (!oversized.ok) assert.equal(oversized.status, 413);

  const valid = parseValidatedImageDataUrl(VALID_TINY_JPEG_DATA_URL);
  assert.equal(valid.ok, true);
});

test('normalizeArtDirectorJson enforces strict schema, safe defaults, and exactly 3 hooks', () => {
  const normalized = normalizeArtDirectorJson(
    '```json\n{"recommendedPack":"clean-tech","safeTextZone":"top","recommendedScrim":95,"hookSuggestions":["Hook One","Hook Two","Hook Three","Extra"],"ctaSuggestion":"SAVE FRAME","rationale":"Clean negative space at top."}\n```'
  );
  assert.equal(normalized.recommendedPack, 'clean-tech');
  assert.equal(normalized.safeTextZone, 'top');
  assert.equal(normalized.recommendedScrim, 80, 'scrim clamped to 80');
  assert.equal(normalized.hookSuggestions.length, 3);
  assert.deepEqual(normalized.hookSuggestions, ['Hook One', 'Hook Two', 'Hook Three']);
  assert.equal(normalized.ctaSuggestion, 'SAVE FRAME');

  const fallback = normalizeArtDirectorJson('not valid json');
  assert.equal(fallback.recommendedPack, 'night-cinema');
  assert.equal(fallback.safeTextZone, 'bottom');
  assert.equal(fallback.hookSuggestions.length, 3);
});

test('POST /api/visual-studio/art-direct enforces auth (401) and routes authenticated calls to gemini-3.8-flash LOW', async () => {
  let capturedModel = '';
  let capturedThinking = '';
  const router = createVisualStudioRouter({
    generateContentImpl: async ({ model, config }) => {
      capturedModel = model;
      capturedThinking = String((config.thinkingConfig as any)?.thinkingLevel || '');
      return {
        text: JSON.stringify({
          recommendedPack: 'warm-minimalist',
          safeTextZone: 'bottom',
          recommendedScrim: 36,
          hookSuggestions: ['First hook', 'Second hook', 'Third hook'],
          ctaSuggestion: 'DM GUIDE',
          rationale: 'Warm matte light pairs with clean bottom typography.',
        }),
      };
    },
  });

  // 1. Unauthenticated request MUST return 401
  const { server, baseUrl } = await startTestServer(router);
  try {
    const unauthRes = await fetch(`${baseUrl}/api/visual-studio/art-direct`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ imageDataUrl: VALID_TINY_JPEG_DATA_URL }),
    });
    assert.equal(unauthRes.status, 401);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }

  // 2. Authenticated request invokes gemini-3.8-flash with thinkingLevel LOW
  const { createGuestAuthRouter } = await import('../src/routes/guestAuthRoutes.ts');
  const authedApp = express();
  authedApp.use(express.json({ limit: '4mb' }));
  authedApp.use('/api/auth', createGuestAuthRouter());
  authedApp.use('/api/visual-studio', router);

  const authedServer = http.createServer(authedApp);
  await new Promise<void>((resolve) => authedServer.listen(0, '127.0.0.1', resolve));
  const port = (authedServer.address() as { port: number }).port;

  try {
    const guestRes = await fetch(`http://127.0.0.1:${port}/api/auth/guest`, {
      method: 'POST',
      headers: {
        Origin: `http://127.0.0.1:${port}`,
      },
    });
    assert.equal(guestRes.ok, true);
    const setCookie = guestRes.headers.get('set-cookie') || '';
    const guestCookiePair = setCookie.split(';')[0];
    assert.ok(guestCookiePair.length > 10, 'issued guest session cookie');

    const okRes = await fetch(`http://127.0.0.1:${port}/api/visual-studio/art-direct`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: guestCookiePair,
      },
      body: JSON.stringify({
        imageDataUrl: VALID_TINY_JPEG_DATA_URL,
        aspectRatio: '9:16',
        headline: 'Morning light study',
      }),
    });
    assert.equal(okRes.status, 200);
    const body = (await okRes.json()) as any;
    assert.equal(body.ok, true);
    assert.equal(body.model, 'gemini-3.8-flash');
    assert.equal(capturedModel, 'gemini-3.8-flash');
    assert.equal(capturedThinking, 'LOW');
    assert.equal(body.direction.recommendedPack, 'warm-minimalist');
    assert.equal(body.direction.hookSuggestions.length, 3);

    // Oversized payload returns 413
    const bigRes = await fetch(`http://127.0.0.1:${port}/api/visual-studio/art-direct`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: guestCookiePair,
      },
      body: JSON.stringify({
        imageDataUrl: 'data:image/jpeg;base64,' + 'A'.repeat(1_550_000),
      }),
    });
    assert.equal(bigRes.status, 413);
  } finally {
    await new Promise<void>((resolve) => authedServer.close(() => resolve()));
  }
});

test('Canvas engine computes exact 9:16 & 4:5 export dimensions, layout slots, all 6 taste packs + Brand Kit, and hides Safe Zones on export', () => {
  assert.deepEqual(getExportDimensions('9:16'), { width: 1080, height: 1920 });
  assert.deepEqual(getExportDimensions('4:5'), { width: 1080, height: 1350 });

  assert.equal(computeLayoutSlotRects('single', 1080, 1920).length, 1);
  assert.equal(computeLayoutSlotRects('split', 1080, 1920).length, 2);
  assert.equal(computeLayoutSlotRects('contact3', 1080, 1920).length, 3);
  assert.equal(computeLayoutSlotRects('polaroid', 1080, 1350).length, 1);

  assert.equal(UNIVERSAL_TASTE_PACKS.length, 6);
  const brandPack = buildBrandKitTastePack({
    primaryAccentHex: '#10B981',
    secondaryAccentHex: '#38BDF8',
    fontPairingId: 'editorial-serif',
    scrimIntensity: 52,
  });
  assert.equal(brandPack.accentColor, '#10B981');
  assert.equal(brandPack.headlineFont, 'playfair');
  assert.equal(brandPack.grade.readabilityScrim, 52);

  // Render export mode (showSafeZones: false) vs preview mode (showSafeZones: true)
  const slide = createInitialSlide(0, 'night-cinema', null, {
    headline: 'Sharp framing beats loud filters.',
  });
  assert.ok(buildCanvasFilterString(slide.grade).includes('contrast('));

  const exportMock = createMockCanvasContext();
  renderSlideToCanvas(exportMock.ctx, slide, {
    width: 1080,
    height: 1920,
    aspectRatio: '9:16',
    showSafeZones: false,
  });
  const exportTexts = exportMock.calls
    .filter((c) => c.op === 'fillText')
    .map((c) => String(c.args[0] || ''));
  assert.equal(
    exportTexts.some((t) => t.includes('IG STORY TOP UI ZONE')),
    false,
    'Instagram safe zones MUST NEVER appear when showSafeZones is false (export)'
  );

  const previewMock = createMockCanvasContext();
  renderSlideToCanvas(previewMock.ctx, slide, {
    width: 1080,
    height: 1920,
    aspectRatio: '9:16',
    showSafeZones: true,
  });
  const previewTexts = previewMock.calls
    .filter((c) => c.op === 'fillText')
    .map((c) => String(c.args[0] || ''));
  assert.equal(
    previewTexts.some((t) => t.includes('IG STORY TOP UI ZONE')),
    true,
    'Instagram safe zones render in preview when toggled on'
  );
});
