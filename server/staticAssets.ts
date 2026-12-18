import path from 'node:path';
import express from 'express';

export const NO_CACHE_HTML_HEADER = 'no-cache, no-store, must-revalidate';
export const IMMUTABLE_ASSET_CACHE_HEADER = 'public, max-age=31536000, immutable';

const STATIC_ASSET_EXT_RE =
  /\.(js|mjs|cjs|css|map|png|jpe?g|gif|webp|avif|svg|ico|woff2?|ttf|otf|eot|wasm)$/i;

export function setNoCacheHtmlHeaders(res: express.Response): void {
  res.setHeader('Cache-Control', NO_CACHE_HTML_HEADER);
  res.setHeader('Pragma', 'no-cache');
  res.setHeader('Expires', '0');
}

export function isStaticAssetRequestPath(requestPath: string): boolean {
  const cleanPath = String(requestPath || '').split(/[?#]/)[0];
  if (!cleanPath) return false;
  if (cleanPath === '/assets' || cleanPath.startsWith('/assets/')) {
    return true;
  }
  return STATIC_ASSET_EXT_RE.test(cleanPath);
}

export function createProductionStaticRouter(distPath: string): express.Router {
  const router = express.Router();

  router.use('/api', (req, res) => {
    return res.status(404).json({
      error: 'API_NOT_FOUND',
      path: req.originalUrl,
    });
  });

  router.use(
    express.static(distPath, {
      setHeaders: (res, filePath) => {
        const normalized = filePath.replace(/\\/g, '/');
        const rel = path.relative(distPath, filePath).replace(/\\/g, '/');
        if (normalized.endsWith('/index.html') || path.basename(normalized) === 'index.html') {
          setNoCacheHtmlHeaders(res);
        } else if (rel === 'assets' || rel.startsWith('assets/') || normalized.includes('/assets/')) {
          res.setHeader('Cache-Control', IMMUTABLE_ASSET_CACHE_HEADER);
        }
      },
    })
  );

  router.get('*', (req, res) => {
    if (req.path === '/api' || req.path.startsWith('/api/')) {
      return res.status(404).json({
        error: 'API_NOT_FOUND',
        path: req.originalUrl,
      });
    }
    if (isStaticAssetRequestPath(req.path)) {
      res.setHeader('Cache-Control', 'no-store');
      return res.status(404).type('text/plain').send('Asset not found');
    }
    setNoCacheHtmlHeaders(res);
    return res.sendFile(path.join(distPath, 'index.html'));
  });

  return router;
}
