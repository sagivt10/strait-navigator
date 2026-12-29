/**
 * Season 3 review server for a phone on the same Wi-Fi network.
 *
 *   node tools/season3/lan-review.mjs [port] [--host <private IPv4>]      (default port 4195)
 *
 * Stop it with Ctrl+C in its terminal.
 *
 * - Listens on this Mac's private Wi-Fi address only (never 0.0.0.0), and answers only clients with
 *   private or loopback addresses, and only requests addressed to that exact host:port (no DNS rebinding).
 * - Serves dist/ and nothing else: GET/HEAD, known file types, no dotfiles, no paths outside dist/.
 * - /api is always refused, and the page may only connect to this server (CSP), so no ranked ticket,
 *   score or leaderboard request can leave the network. Season 3 review voyages are practice anyway.
 * - The prototype switch is local-only by design. This server enables it for its own address alone, by
 *   editing the two served copies of the switch in memory. Nothing on disk changes, and presentation.js
 *   and the production guard are untouched.
 */
import http from 'node:http';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '../../dist');
const args = process.argv.slice(2), hostFlag = args.indexOf('--host');
const port = Number(args.find((a, i) => /^\d+$/.test(a) && args[i - 1] !== '--host')) || 4195;

export const isPrivateIPv4 = ip => /^10\./.test(ip) || /^192\.168\./.test(ip) || /^172\.(1[6-9]|2\d|3[01])\./.test(ip) || /^169\.254\./.test(ip);
export const isLoopback = ip => /^127\./.test(ip) || ip === '::1';
const clientIp = socket => String(socket.remoteAddress || '').replace(/^::ffff:/, '');

function lanAddress() {
  for (const list of Object.values(os.networkInterfaces())) for (const a of list || [])
    if (a.family === 'IPv4' && !a.internal && isPrivateIPv4(a.address) && !a.address.startsWith('169.254.')) return a.address;
  return null;
}
const host = hostFlag >= 0 ? args[hostFlag + 1] : lanAddress();
if (!host || !(isPrivateIPv4(host) || isLoopback(host))) {
  console.error('No private Wi-Fi address found. Join a Wi-Fi network, or pass --host <private IPv4>.');
  process.exit(1);
}
const origin = `${host}:${port}`;

// The two copies of the local-only switch that this server opens for its own address.
const SWITCH = '  if (!isLocal(place)) return null;';
const OPENED = `  if (!isLocal(place) && place?.host !== ${JSON.stringify(origin)}) return null; // lan-review.mjs, served copy only`;
const PATCHED = new Set(['/hud-arc.js', '/season3-prototype.js']);

const types = {'.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css', '.glb': 'model/gltf-binary', '.pmz': 'application/octet-stream', '.mp3': 'audio/mpeg', '.wav': 'audio/wav',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml', '.webp': 'image/webp', '.json': 'application/json', '.txt': 'text/plain', '.ico': 'image/x-icon',
  '.woff2': 'font/woff2', '.ktx2': 'image/ktx2', '.bin': 'application/octet-stream', '.wasm': 'application/wasm'};
const headers = {'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer',
  'Content-Security-Policy': "default-src 'self' 'unsafe-inline' data: blob:; connect-src 'self' data: blob:"};
// A refused request may still be sending its body; close that connection rather than let a client reuse it mid-body.
const send = (res, status, type, body) => { res.writeHead(status, {...headers, 'Content-Type': type, ...(status >= 400 ? {Connection: 'close'} : {})}); res.end(body); };
const deny = (res, status, why) => send(res, status, 'text/plain; charset=utf-8', why);

const server = http.createServer(async (req, res) => {
  req.resume(); // discard any request body, so a refused write closes cleanly
  try {
    const ip = clientIp(req.socket);
    if (!isPrivateIPv4(ip) && !isLoopback(ip)) return deny(res, 403, 'local network only');
    if ((req.headers.host || '') !== origin) return deny(res, 403, 'wrong host');
    const url = new URL(req.url, `http://${origin}`);
    if (url.pathname.startsWith('/api')) return send(res, 503, 'application/json', '{"error":{"message":"Season 3 review: practice only"}}');
    if (req.method !== 'GET' && req.method !== 'HEAD') return deny(res, 405, 'read only');
    const rel = url.pathname === '/' ? '/index.html' : decodeURIComponent(url.pathname);
    if (rel.split('/').some(part => part.startsWith('.'))) return deny(res, 404, 'not found');
    const file = path.resolve(root, '.' + rel), type = types[path.extname(file).toLowerCase()];
    if (!file.startsWith(root + path.sep) || !type) return deny(res, 404, 'not found');
    let body = await fs.readFile(file);
    if (PATCHED.has(rel)) {
      const text = body.toString();
      if (text.split(SWITCH).length !== 2) { console.error(`Switch not found exactly once in ${rel}; refusing to serve it.`); return deny(res, 500, 'review switch mismatch'); }
      body = text.replace(SWITCH, OPENED);
    }
    send(res, 200, type, req.method === 'HEAD' ? '' : body);
  } catch (error) { deny(res, error.code === 'ENOENT' || error.code === 'EISDIR' ? 404 : 500, 'error'); }
});
server.listen(port, host, () => {
  console.log(`Season 3 review on this Wi-Fi network (practice only, /api refused):`);
  console.log(`  http://${origin}/?look=public&s3=D&hud=arc`);
  console.log(`Defeat cinematic shortcut (this practice voyage is lost 3 s in):`);
  console.log(`  http://${origin}/?look=public&s3=D&hud=arc&defeat=1`);
  console.log('Stop: Ctrl+C here.');
});
