/** Production server: the built app, the room service, and security headers. Run `npm run build` first. */
import { createReadStream, existsSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, join, normalize } from 'node:path';
import { createBrotliCompress, createGzip } from 'node:zlib';
import { createRooms } from './app.ts';
import { env, publicConfig } from './env.ts';
import { headersFor } from './headers.ts';

const dist = join(import.meta.dirname, '../dist');
const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml',
  '.json': 'application/json', '.wasm': 'application/wasm', '.txt': 'text/plain; charset=utf-8', '.webmanifest': 'application/manifest+json', '.png': 'image/png',
};
if (!existsSync(join(dist, 'index.html'))) { console.error('Nothing built yet. Run: npm run build'); process.exit(1); }

const rooms = createRooms();
const server = createServer((req, res) => void rooms.http(req, res, () => {
  if (req.method !== 'GET' && req.method !== 'HEAD') return void res.writeHead(405).end();
  let path = '/';
  try { path = normalize(decodeURIComponent(new URL(req.url ?? '/', 'http://x').pathname)); } catch { return void res.writeHead(400).end(); }
  let file = join(dist, path);
  // Room links and the Spotify callback are pages of the app. A missing asset is a real 404.
  if (!file.startsWith(dist) || !existsSync(file) || statSync(file).isDirectory()) {
    if (extname(path)) return void res.writeHead(404).end();
    path = '/index.html';
    file = join(dist, path);
  }
  const type = TYPES[extname(file)] ?? 'application/octet-stream', accepts = String(req.headers['accept-encoding'] ?? '');
  const enc = /text|javascript|json|svg|wasm|manifest/.test(type) ? (/\bbr\b/.test(accepts) ? 'br' : /\bgzip\b/.test(accepts) ? 'gzip' : '') : '';
  res.writeHead(200, { ...headersFor(path), 'Content-Type': type, Vary: 'Accept-Encoding', ...(enc && { 'Content-Encoding': enc }) });
  if (req.method === 'HEAD') return void res.end();
  const src = createReadStream(file);
  if (!enc) return void src.pipe(res);
  // Quality 5: the default (11) spends seconds on the analysis worker.
  src.pipe(enc === 'br' ? createBrotliCompress({ params: { 1: 5 } }) : createGzip()).pipe(res);
}));
rooms.attach(server);
server.listen(env.port, env.host, () => {
  const c = publicConfig();
  console.log(`\n  Jukebox DTP    http://127.0.0.1:${env.port}`);
  console.log(c.reachable ? `  For guests     ${c.shareBase}\n` : '  Only this computer can open it. Set HOST=0.0.0.0 to let guests on your network join.\n');
});
