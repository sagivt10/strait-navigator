// The Wi-Fi review server serves dist/ only, refuses /api and writes, checks the Host header, and opens the
// prototype switch for its own address in the served copies only. Runs on 127.0.0.1 here.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import http from 'node:http';
import {spawn} from 'node:child_process';

const port = 21000 + process.pid % 20000, origin = `127.0.0.1:${port}`;
const child = spawn(process.execPath, ['tools/season3/lan-review.mjs', String(port), '--host', '127.0.0.1'], {stdio: ['ignore', 'pipe', 'inherit']});
const ask = (path, {method = 'GET', host = origin, body} = {}) => new Promise((resolve, reject) => {
  const req = http.request({host: '127.0.0.1', port, path, method, headers: {host}}, res => { let text = ''; res.on('data', d => text += d); res.on('end', () => resolve({status: res.statusCode, headers: res.headers, text})); });
  req.on("error", e => reject(new Error(`${method} ${path}: ${e.message}`))); req.end(body);
});
try {
  await new Promise((resolve, reject) => { child.stdout.once('data', resolve); child.once('exit', () => reject(new Error('server did not start'))); });
  const home = await ask('/');
  assert.equal(home.status, 200); assert.match(home.headers['content-type'], /text\/html/);
  assert.match(home.headers['content-security-policy'], /connect-src 'self'/, 'the page may only connect back to this server');
  assert.equal((await ask('/', {host: 'evil.example'})).status, 403, 'wrong Host header refused');
  assert.equal((await ask('/', {host: `localhost:${port}`})).status, 403, 'only the exact address it listens on');
  for (const [path, method] of [['/api/leaderboard', 'GET'], ['/api/runs', 'POST'], ['/api/runs/x/submit', 'POST']]) assert.equal((await ask(path, {method, body: '{}'})).status, 503, path);
  assert.equal((await ask('/index.html', {method: 'POST', body: 'x'})).status, 405);
  for (const path of ['/.git/config', '/%2e%2e/package.json', '/..%2fpackage.json', '/../server/api.js', '/README.md', '/dist'])
    assert.notEqual((await ask(path)).status, 200, `${path} must not be served`);
  for (const file of ['hud-arc.js', 'season3-prototype.js']) {
    const served = (await ask(`/${file}`)).text, disk = await fs.readFile(`dist/${file}`, 'utf8');
    assert.ok(disk.includes('  if (!isLocal(place)) return null;'), `${file} on disk keeps the local-only guard`);
    assert.ok(!disk.includes('lan-review'), `${file} on disk is not changed`);
    assert.ok(served.includes(`place?.host !== "${origin}") return null; // lan-review.mjs`), `${file} served copy opens the switch for ${origin} only`);
    assert.equal(served.replace(/ && place\?\.host !== "[^"]+"\) return null; \/\/ lan-review\.mjs, served copy only/, ') return null;'), disk, `${file}: nothing else differs`);
  }
  assert.equal((await ask('/presentation.js')).text, await fs.readFile('dist/presentation.js', 'utf8'), 'the global local-host guard is served unchanged');
  assert.equal((await ask('/game.js')).text, await fs.readFile('dist/game.js', 'utf8'), 'game.js is served unchanged');
  console.log('PASS: Wi-Fi review server: dist only, /api and writes refused, Host checked, switch opened for its own address in served copies only');
} finally { child.kill(); }
