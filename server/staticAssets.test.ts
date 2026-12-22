import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import express from 'express';
import {
  IMMUTABLE_ASSET_CACHE_HEADER,
  NO_CACHE_HTML_HEADER,
  createProductionStaticRouter,
  isStaticAssetRequestPath,
} from './staticAssets.ts';

async function withDistServer(
  run: (baseUrl: string) => Promise<void>
): Promise<void> {
  const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'youtumax-dist-test-'));
  const assetsDir = path.join(tempRoot, 'assets');
  fs.mkdirSync(assetsDir, { recursive: true });
  fs.writeFileSync(
    path.join(tempRoot, 'index.html'),
    '<!doctype html><html><body><div id="root"></div></body></html>',
    'utf8'
  );
  fs.writeFileSync(
    path.join(assetsDir, 'SfxVaultView-TEST1234.js'),
    'export const ok = true;\n',
    'utf8'
  );

  const app = express();
  app.use(createProductionStaticRouter(tempRoot));

  const server = await new Promise<http.Server>((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });

  try {
    const addr = server.address();
    assert.ok(addr && typeof addr === 'object');
    await run(`http://127.0.0.1:${addr.port}`);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    fs.rmSync(tempRoot, { recursive: true, force: true });
  }
}

test('isStaticAssetRequestPath distinguishes asset paths and static extensions from SPA routes', () => {
  assert.equal(isStaticAssetRequestPath('/assets/SfxVaultView-DG8Cdbjn.js'), true);
  assert.equal(isStaticAssetRequestPath('/assets/unknown-chunk'), true);
  assert.equal(isStaticAssetRequestPath('/vendor/worker.mjs?v=1'), true);
  assert.equal(isStaticAssetRequestPath('/styles/app.css'), true);
  assert.equal(isStaticAssetRequestPath('/app.js.map'), true);
  assert.equal(isStaticAssetRequestPath('/logo.png'), true);
  assert.equal(isStaticAssetRequestPath('/icon.svg'), true);
  assert.equal(isStaticAssetRequestPath('/fonts/inter.woff2'), true);

  assert.equal(isStaticAssetRequestPath('/'), false);
  assert.equal(isStaticAssetRequestPath('/studio/script'), false);
  assert.equal(isStaticAssetRequestPath('/discover/videoradar'), false);
  assert.equal(isStaticAssetRequestPath('/index.html'), false);
});

test('Express production static router sets no-cache on index.html, immutable on hashed assets, and 404 text/plain on missing chunks', async () => {
  await withDistServer(async (baseUrl) => {
    // 1. Root, legal routes, & SPA routes serve index.html with strict no-cache headers
    for (const route of [
      '/',
      '/impressum',
      '/privacy',
      '/terms',
      '/withdraw',
      '/withdrawal',
      '/studio/sfx-vault',
      '/index.html',
    ]) {
      const res = await fetch(`${baseUrl}${route}`);
      assert.equal(res.status, 200, `${route} should return 200`);
      assert.match(res.headers.get('content-type') || '', /text\/html/i);
      assert.equal(res.headers.get('cache-control'), NO_CACHE_HTML_HEADER);
      assert.equal(res.headers.get('pragma'), 'no-cache');
      assert.equal(res.headers.get('expires'), '0');
    }

    // 2. Existing hashed chunk under /assets/* gets 1-year immutable Cache-Control
    const assetRes = await fetch(`${baseUrl}/assets/SfxVaultView-TEST1234.js`);
    assert.equal(assetRes.status, 200);
    assert.match(assetRes.headers.get('content-type') || '', /javascript/i);
    assert.equal(assetRes.headers.get('cache-control'), IMMUTABLE_ASSET_CACHE_HEADER);

    // 3. Missing chunk under /assets/* or static extensions returns clean 404 text/plain (never HTML!)
    for (const missingPath of [
      '/assets/missing-chunk.js',
      '/assets/SfxVaultView-DG8Cdbjn.js',
      '/assets/missing.css',
      '/missing-worker.mjs',
      '/missing.map',
      '/missing.woff2',
    ]) {
      const missingRes = await fetch(`${baseUrl}${missingPath}`);
      const missingBody = await missingRes.text();
      assert.equal(missingRes.status, 404, `${missingPath} must return HTTP 404`);
      assert.match(missingRes.headers.get('content-type') || '', /text\/plain/i);
      assert.doesNotMatch(missingBody, /<!doctype html>/i);
      assert.equal(missingRes.headers.get('cache-control'), 'no-store');
    }

    // 4. Unmatched /api/* returns JSON 404
    const apiRes = await fetch(`${baseUrl}/api/does-not-exist`);
    assert.equal(apiRes.status, 404);
    const apiJson = (await apiRes.json()) as { error?: string };
    assert.equal(apiJson.error, 'API_NOT_FOUND');
  });
});
