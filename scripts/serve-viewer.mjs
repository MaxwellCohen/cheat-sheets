#!/usr/bin/env node
/**
 * Zero-dependency static server for viewer/.
 * Usage: node scripts/serve-viewer.mjs [port]
 */
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { viewerDir } from './lib/paths.mjs';

const port = Number(process.argv[2] || process.env.PORT || 4173);

/** @type {Record<string, string>} */
const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
};

const viewerRoot = path.resolve(viewerDir);
const viewerPrefix = viewerRoot.endsWith(path.sep) ? viewerRoot : viewerRoot + path.sep;

/**
 * Resolve a URL path to a file under viewer/, or null if outside the root.
 * @param {string} pathname
 */
export function resolveViewerPath(pathname) {
  let rel = decodeURIComponent(pathname || '/');
  if (rel === '/') rel = 'index.html';
  rel = rel.replace(/^\/+/, '');
  const filePath = path.resolve(viewerRoot, rel);
  if (filePath !== viewerRoot && !filePath.startsWith(viewerPrefix)) return null;
  return filePath;
}

export function createViewerServer() {
  return http.createServer((req, res) => {
    try {
      const url = new URL(req.url || '/', 'http://127.0.0.1');
      const filePath = resolveViewerPath(url.pathname);
      if (!filePath) {
        res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' }).end('Forbidden');
        return;
      }
      if (!fs.existsSync(filePath) || !fs.statSync(filePath).isFile()) {
        res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }).end('Not found');
        return;
      }
      const ext = path.extname(filePath).toLowerCase();
      res.writeHead(200, { 'Content-Type': TYPES[ext] || 'application/octet-stream' });
      fs.createReadStream(filePath).pipe(res);
    } catch (err) {
      res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' }).end(String(err));
    }
  });
}

const isMain =
  process.argv[1] &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isMain) {
  if (!fs.existsSync(path.join(viewerRoot, 'index.html'))) {
    console.error('serve-viewer: viewer/index.html missing — run npm run build first');
    process.exit(1);
  }
  const server = createViewerServer();
  server.listen(port, '127.0.0.1', () => {
    console.log(`serve-viewer: http://127.0.0.1:${port}/`);
  });
}
