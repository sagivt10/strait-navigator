/**
 * Season 3 release-candidate review server: the release game with a private, in-memory test leaderboard.
 *
 *   node tools/season3/rc-server.mjs [port] [--host <private IPv4>] [--mode active|preview]      (default port 4197, mode active)
 *
 * Stop it with Ctrl+C in its terminal. Every score it holds is gone when it stops.
 *
 * - Two listeners, never 0.0.0.0: this Mac's private Wi-Fi address (for a phone on the same network) and 127.0.0.1.
 *   Only private or loopback clients, and only requests addressed to that exact host:port (no DNS rebinding).
 * - Serves dist/ unchanged, nothing else: GET/HEAD, known file types, no dotfiles, no paths outside dist/.
 * - /api is the real server/api.js (ticket, replay re-simulation, scoring, version routing) with SN_SEASON3=active
 *   and an in-memory store that applies the database's own rules. No Supabase, no credentials, no outside
 *   connection: the page may only connect back to this server (CSP).
 * - It does not open the review switch: on the Wi-Fi address the page is exactly the release experience.
 * - On this Mac the game treats localhost as a review host and draws the old Season 2 graphics unless ?look=public is
 *   given (dist/presentation.js). So the page opened here without a look is redirected to ?look=public: same as players.
 */
import http from 'node:http';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {randomBytes} from 'node:crypto';
import {createApi} from '../../server/api.js';
import {createMemoryStore} from './memory-store.mjs';
import {isLocal} from '../../dist/presentation.js';

const root = path.resolve(import.meta.dirname, '../../dist');
const args = process.argv.slice(2), flag = name => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : null; };
const port = Number(args.find((a, i) => /^\d+$/.test(a) && !['--host', '--mode'].includes(args[i - 1]))) || 4197;
const mode = flag('--mode') === 'preview' ? 'preview' : 'active';

export const isPrivateIPv4 = ip => /^10\./.test(ip) || /^192\.168\./.test(ip) || /^172\.(1[6-9]|2\d|3[01])\./.test(ip) || /^169\.254\./.test(ip);
export const isLoopback = ip => /^127\./.test(ip) || ip === '::1';
const clientIp = socket => String(socket.remoteAddress || '').replace(/^::ffff:/, '');
function lanAddress() {
  for (const list of Object.values(os.networkInterfaces())) for (const a of list || [])
    if (a.family === 'IPv4' && !a.internal && isPrivateIPv4(a.address) && !a.address.startsWith('169.254.')) return a.address;
  return null;
}
const lan = flag('--host') || lanAddress();
if (lan && !(isPrivateIPv4(lan) || isLoopback(lan))) { console.error('--host must be a private IPv4 address.'); process.exit(1); }

const store = createMemoryStore({log: line => console.log(`[leaderboard] ${line}`)});
const api = createApi({store, env: {LEADERBOARD_RATE_SALT: randomBytes(32).toString('hex'), SN_SEASON3: mode}});

const types = {'.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css', '.glb': 'model/gltf-binary', '.pmz': 'application/octet-stream', '.mp3': 'audio/mpeg', '.wav': 'audio/wav',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml', '.webp': 'image/webp', '.json': 'application/json', '.txt': 'text/plain', '.ico': 'image/x-icon'};
const headers = {'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer',
  'Content-Security-Policy': "default-src 'self' 'unsafe-inline' data: blob:; connect-src 'self' data: blob:"};
const send = (res, status, type, body, extra = {}) => { res.writeHead(status, {...headers, 'Content-Type': type, ...extra, ...(status >= 400 ? {Connection: 'close'} : {})}); res.end(body); };
const deny = (res, status, why) => send(res, status, 'text/plain; charset=utf-8', why);

const HOP = new Set(['host', 'connection', 'content-length', 'transfer-encoding', 'keep-alive', 'upgrade', 'expect']);
// The served lobby says plainly that this is the local test environment; the file on disk is unchanged.
const BADGE = '<div id="rc-env" role="note" style="position:fixed;left:50%;transform:translateX(-50%);white-space:nowrap;top:max(4px,env(safe-area-inset-top));z-index:70;padding:4px 8px;border-radius:6px;background:#3d0f2bdd;border:1px solid #ff9bd1;color:#ffe3f2;font:11px/1.3 system-ui,sans-serif;pointer-events:none">LOCAL TEST · Season 3 release candidate · not public</div><style>body.s3-playing:not(.sn-over) #rc-env{display:none}</style>';
async function readBody(req, limit = 4 * 1024 * 1024 + 1) {
  const chunks = []; let n = 0;
  for await (const chunk of req) { n += chunk.length; if (n > limit) break; chunks.push(chunk); }
  return Buffer.concat(chunks);
}

function handler(origin, allowedHosts) {
  return async (req, res) => {
    try {
      const ip = clientIp(req.socket);
      if (!isPrivateIPv4(ip) && !isLoopback(ip)) { req.resume(); return deny(res, 403, 'local network only'); }
      if (!allowedHosts.includes(req.headers.host || '')) { req.resume(); return deny(res, 403, 'wrong host'); }
      const url = new URL(req.url, `http://${req.headers.host}`);
      if (url.pathname.startsWith('/api')) {
        const body = ['POST', 'PUT', 'PATCH'].includes(req.method) ? await readBody(req) : undefined;
        const request = new Request(url, {method: req.method, headers: Object.entries(req.headers).filter(([k]) => !HOP.has(k)).map(([k, v]) => [k, String(v)]), body});
        const response = await api(request, {ip});
        return send(res, response.status, response.headers.get('content-type') || 'application/json', Buffer.from(await response.arrayBuffer()),
          response.headers.get('retry-after') ? {'Retry-After': response.headers.get('retry-after')} : {});
      }
      req.resume();
      if (req.method !== 'GET' && req.method !== 'HEAD') return deny(res, 405, 'read only');
      const rel = url.pathname === '/' ? '/index.html' : decodeURIComponent(url.pathname);
      if (rel === '/index.html' && isLocal(url) && !url.searchParams.has('look')) { url.searchParams.set('look', 'public'); return send(res, 302, 'text/plain; charset=utf-8', '', {Location: `/${url.search}`}); }
      if (rel.split('/').some(part => part.startsWith('.'))) return deny(res, 404, 'not found');
      const file = path.resolve(root, '.' + rel), type = types[path.extname(file).toLowerCase()];
      if (!file.startsWith(root + path.sep) || !type) return deny(res, 404, 'not found');
      let body = await fs.readFile(file);
      if (rel === '/index.html') { const text = body.toString(); if (text.split('</body>').length !== 2) return deny(res, 500, 'page mismatch'); body = text.replace('</body>', BADGE + '</body>'); }
      send(res, 200, type, req.method === 'HEAD' ? '' : body);
    } catch (error) { deny(res, error.code === 'ENOENT' || error.code === 'EISDIR' ? 404 : 500, 'error'); }
  };
}

const listeners = [['127.0.0.1', [`127.0.0.1:${port}`, `localhost:${port}`]], ...(lan && lan !== '127.0.0.1' ? [[lan, [`${lan}:${port}`]]] : [])];
let ready = 0;
for (const [host, allowed] of listeners) {
  http.createServer(handler(`${host}:${port}`, allowed)).listen(port, host, () => {
    if (++ready < listeners.length) return;
    console.log(`Season 3 release candidate · LOCAL TEST ENVIRONMENT · test leaderboard in memory (SN_SEASON3=${mode}), nothing leaves this Mac`);
    console.log(`  This Mac:  http://localhost:${port}/`);
    if (lan && lan !== '127.0.0.1') console.log(`  Phone on the same Wi-Fi:  http://${lan}:${port}/`);
    console.log('Stop: Ctrl+C here (the test scores are discarded).');
  });
}
