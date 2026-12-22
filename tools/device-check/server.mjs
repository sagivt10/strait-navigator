/**
 * One-tap performance check for a real phone or the presentation computer.
 *
 *   node tools/device-check/server.mjs [port] [report folder]
 *
 * Listens on 127.0.0.1 only. A phone reaches it over USB through Chrome's port
 * forwarding, so it also sees "localhost" and the comparison stays available.
 * /api is always refused: nothing reaches the leaderboard. The shipped files
 * are never edited; the check is appended to game.js in memory, on /check only.
 */
import http from 'node:http';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
const here = import.meta.dirname, root = path.resolve(here, '../../dist'), port = Number(process.argv[2]) || 4180, out = path.resolve(process.argv[3] || path.join(os.tmpdir(), 'strait-device-check'));
const types = {'.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css', '.glb': 'model/gltf-binary', '.mp3': 'audio/mpeg', '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml', '.webp': 'image/webp', '.json': 'application/json'};
const headers = {'Cache-Control': 'no-store', 'Content-Security-Policy': "default-src 'self' 'unsafe-inline' data: blob:; connect-src 'self' data: blob:"};
const send = (res, status, type, body) => { res.writeHead(status, {...headers, 'Content-Type': type}); res.end(body); };
await fs.mkdir(out, {recursive: true});

http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://localhost'), host = (req.headers.host || '').replace(/:\d+$/, '');
    if (!['localhost', '127.0.0.1'].includes(host)) return send(res, 403, 'text/plain', 'localhost only');
    if (url.pathname.startsWith('/api')) return send(res, 503, 'application/json', '{"error":{"message":"Local device check"}}');
    if (url.pathname === '/report' && req.method === 'POST') {
      const chunks = []; let size = 0; for await (const chunk of req) { size += chunk.length; if (size > 1e6) return send(res, 413, 'text/plain', 'too large'); chunks.push(chunk); }
      const report = JSON.parse(Buffer.concat(chunks)), file = path.join(out, `report-${new Date().toISOString().replace(/[:.]/g, '-')}.json`);
      await fs.writeFile(file, JSON.stringify(report, null, 1)); console.log(`\nReport saved: ${file}`); console.table(report.rows); if (report.heat) console.table(report.heat);
      return send(res, 200, 'text/plain', 'saved');
    }
    if (url.pathname === '/check' && (url.searchParams.get('coast') !== 'cinematic' || url.searchParams.get('sea') !== 'dynamic' || url.searchParams.get('assets') !== 'new')) { url.searchParams.set('coast', 'cinematic'); url.searchParams.set('sea', 'dynamic'); url.searchParams.set('assets', 'new'); res.writeHead(302, {...headers, Location: `/check${url.search}`}); return res.end(); }
    const page = url.pathname === '/' || url.pathname === '/check', file = path.resolve(root, '.' + (page ? '/index.html' : decodeURIComponent(url.pathname)));
    if (!file.startsWith(root + path.sep)) return send(res, 403, 'text/plain', 'no');
    let body = await fs.readFile(file);
    if (url.pathname === '/check') body = body.toString().replace('src="game.js?v=21"', 'src="game.js?check=1"');
    if (url.pathname === '/game.js' && url.searchParams.has('check')) body = `globalThis.__checkId=0;const requestAnimationFrame=f=>{globalThis.__checkFrame=f;const id=++globalThis.__checkId;globalThis.requestAnimationFrame(t=>{if(id===globalThis.__checkId&&!globalThis.__checkHold){globalThis.__checkDraws=(globalThis.__checkDraws||0)+1;f(t)}})};\n${body}\n${await fs.readFile(path.join(here, 'client.js'), 'utf8')}`;
    send(res, 200, types[path.extname(file)] || 'application/octet-stream', body);
  } catch (error) { send(res, error.code === 'ENOENT' ? 404 : 500, 'text/plain', 'error'); }
}).listen(port, '127.0.0.1', () => console.log(`Game:  http://localhost:${port}/?coast=cinematic&sea=dynamic&assets=new\nCheck: http://localhost:${port}/check\nReports: ${out}`));
