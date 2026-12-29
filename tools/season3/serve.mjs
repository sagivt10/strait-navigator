/**
 * Season 3 prototype review server.
 *
 *   node tools/season3/serve.mjs [port]        (default 4190)
 *
 * Serves dist/ on 127.0.0.1 only, so nothing on the network can reach it. A phone
 * reaches it over USB through Chrome's port forwarding and sees "localhost", which
 * is what enables the prototype switch. /api is always refused: no ranked ticket,
 * no score and no leaderboard request can leave this machine.
 */
import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
const root = path.resolve(import.meta.dirname, '../../dist'), port = Number(process.argv[2]) || 4190;
const types = {'.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css', '.glb': 'model/gltf-binary', '.pmz': 'application/octet-stream', '.mp3': 'audio/mpeg', '.wav': 'audio/wav', '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml', '.webp': 'image/webp', '.json': 'application/json', '.txt': 'text/plain'};
const headers = {'Cache-Control': 'no-store', 'Content-Security-Policy': "default-src 'self' 'unsafe-inline' data: blob:; connect-src 'self' data: blob:"};
const send = (res, status, type, body) => { res.writeHead(status, {...headers, 'Content-Type': type}); res.end(body); };
http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://localhost'), host = (req.headers.host || '').replace(/:\d+$/, '');
    if (!['localhost', '127.0.0.1'].includes(host)) return send(res, 403, 'text/plain', 'localhost only');
    if (url.pathname.startsWith('/api')) return send(res, 503, 'application/json', '{"error":{"message":"Season 3 prototype: practice only"}}');
    if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, 'text/plain', 'read only');
    const file = path.resolve(root, '.' + (url.pathname === '/' ? '/index.html' : decodeURIComponent(url.pathname)));
    if (!file.startsWith(root + path.sep)) return send(res, 403, 'text/plain', 'no');
    send(res, 200, types[path.extname(file)] || 'application/octet-stream', await fs.readFile(file));
  } catch (error) { send(res, error.code === 'ENOENT' ? 404 : 500, 'text/plain', 'error'); }
}).listen(port, '127.0.0.1', () => console.log(`Season 3 prototype: http://localhost:${port}/?look=public&s3=D&charge=1`));
