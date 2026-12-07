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
  let rel;
  try {
    rel = decodeURIComponent(pathname || '/');
  } catch {
    return null; // malformed percent-encoding
  }
  if (rel.includes('\0')) return null;
  if (rel === '/') rel = 'index.html';
  rel = rel.replace(/^\/+/, '');
  const filePath = path.resolve(viewerRoot, rel);
  if (filePath !== viewerRoot && !filePath.startsWith(viewerPrefix)) return null;
  return filePath;
}

export function createViewerServer() {
  return http.createServer((req, res) => {
    try {
      if (req.method !== 'GET' && req.method !== 'HEAD') {
        res.writeHead(405, { Allow: 'GET, HEAD', 'Content-Type': 'text/plain; charset=utf-8' }).end('Method not allowed');
        return;
      }
      // Take the path straight from the request line: new URL() would normalize "/../" away
      // before the traversal check sees it.
      const pathname = (req.url || '/').split(/[?#]/)[0];
      const filePath = resolveViewerPath(pathname);
      if (!filePath) {
        res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' }).end('Forbidden');
        return;
      }
      if (!fs.existsSync(filePath) || !fs.statSync(filePath).isFile()) {
        res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }).end('Not found');
        return;
      }
      const ext = path.extname(filePath).toLowerCase();
      res.writeHead(200, {
        'Content-Type': TYPES[ext] || 'application/octet-stream',
        'X-Content-Type-Options': 'nosniff',
        'Cache-Control': 'no-cache',
      });
      if (req.method === 'HEAD') res.end();
      else fs.createReadStream(filePath).pipe(res);
    } catch (err) {
      console.error(err);
      res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' }).end('Internal error');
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
  const port = Number(process.argv[2] || process.env.PORT || 4173);
  if (!Number.isInteger(port) || port < 0 || port > 65535) {
    console.error('serve-viewer: invalid port');
    process.exit(1);
  }
  const server = createViewerServer();
  server.on('error', (err) => {
    console.error(`serve-viewer: ${err.message}`);
    process.exit(1);
  });
  server.listen(port, '127.0.0.1', () => {
    const { port: bound } = /** @type {import('node:net').AddressInfo} */ (server.address());
    console.log(`serve-viewer: http://127.0.0.1:${bound}/`);
  });
}
