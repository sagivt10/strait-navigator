// Release-candidate review server (tools/season3/rc-server.mjs) and its in-memory test leaderboard.
// Runs on 127.0.0.1 only. The full ranked flow in a browser is `node tools/season3/hud-check.mjs <out> rc`.
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import http from 'node:http';
import {spawn} from 'node:child_process';
import {createHash} from 'node:crypto';
import {createMemoryStore} from './tools/season3/memory-store.mjs';

// 1. The memory store applies the database's rules.
{
  let t = Date.parse('2027-01-01T00:00:00Z'); const s = createMemoryStore({now: () => t});
  const hash = x => createHash('sha256').update(x).digest('hex');
  const run = (id, v = 'v22') => ({id, token_hash: hash(id), seed: 1, version: v === 'v22' ? 'v22-replay-1' : 'v21-replay-1', board_version: v === 'v22' ? 'v22-1' : 'v21-1', rate_key: hash('k')});
  const sub = (id, total, time, extra = {}) => ({id, token_hash: hash(id), version: 'v22-replay-1', board_version: 'v22-1', name: 'Captain Test', digest: hash(id + total), result: {total, time, health: 1, status: 'lost'}, verified_run: {}, ...extra});
  await s.create(run('a')); await s.create(run('b')); await s.create(run('c'));
  await assert.rejects(s.submit(sub('a', 500, 30)), {code: 'too_fast'}, 'a voyage cannot be longer than the time since its ticket');
  t += 60000;
  const a = await s.submit(sub('a', 500, 40)); assert.equal(a.rank, 1);
  assert.deepEqual(await s.submit(sub('a', 500, 40)), a, 'the same submission again is idempotent');
  await assert.rejects(s.submit(sub('a', 900, 40)), {code: 'conflict'}, 'a different result for a saved run');
  await assert.rejects(s.submit({...sub('b', 100, 10), token_hash: hash('x')}), {code: 'token'});
  await assert.rejects(s.submit({...sub('b', 100, 10), board_version: 'v21-1'}), {code: 'version'}, 'no cross-season entry');
  await assert.rejects(s.submit(sub('b', 200000, 10)), {code: 'unavailable'}, 'the score limit of sn_entries');
  const b = await s.submit(sub('b', 500, 20)); assert.equal(b.rank, 1, 'same score, faster time ranks first'); assert.equal(b.board.total, 2);
  t += 31 * 60000; await assert.rejects(s.submit(sub('c', 100, 10)), {code: 'expired'});
  assert.equal((await s.board('v21-1')).total, 0, 'boards are per season');
  assert.equal(await s.rate(hash('k'), 'x', 1, 60), true); assert.equal(await s.rate(hash('k'), 'x', 1, 60), false);
  console.log('PASS: memory store: too_fast, idempotent retry, conflict, token, cross-season refusal, score limit, ranking, expiry, per-season boards, rate limit');
}

// 2. The server: dist only, Host checked, real API with the Season 3 board active.
const port = 22000 + process.pid % 20000, origin = `127.0.0.1:${port}`;
const child = spawn(process.execPath, ['tools/season3/rc-server.mjs', String(port), '--host', '127.0.0.1'], {stdio: ['ignore', 'pipe', 'inherit']});
const ask = (path, {method = 'GET', host = origin, body, type} = {}) => new Promise((resolve, reject) => {
  const req = http.request({host: '127.0.0.1', port, path, method, headers: {host, ...(type ? {'content-type': type} : {})}}, res => { let text = ''; res.on('data', d => text += d); res.on('end', () => resolve({status: res.statusCode, headers: res.headers, text})); });
  req.on('error', e => reject(new Error(`${method} ${path}: ${e.message}`))); req.end(body);
});
try {
  await new Promise((resolve, reject) => { child.stdout.once('data', resolve); child.once('exit', () => reject(new Error('server did not start'))); });
  for (const [asked, to] of [['/', '/?look=public'], ['/index.html?debug=1', '/?debug=1&look=public']]) {
    const r = await ask(asked); assert.equal(r.status, 302); assert.equal(r.headers.location, to, 'on this Mac the plain address opens the graphics players get, not the old look');
  }
  assert.equal((await ask('/?look=classic')).status, 200, 'an explicit look is respected');
  const home = await ask('/?look=public'), disk = await fs.readFile('dist/index.html', 'utf8');
  assert.equal(home.status, 200); assert.match(home.headers['content-security-policy'], /connect-src 'self'/, 'the page may only connect back to this server');
  assert.match(home.text, /id="rc-env"[^>]*>LOCAL TEST · Season 3 release candidate/, 'the served lobby says it is a local test');
  assert.equal(home.text.replace(/<div id="rc-env".*?<\/style>/, ''), disk, 'nothing else in the page differs');
  assert.equal((await ask('/game.js')).text, await fs.readFile('dist/game.js', 'utf8'), 'game.js served unchanged');
  assert.equal((await ask('/hud-arc.js')).text, await fs.readFile('dist/hud-arc.js', 'utf8'), 'the review switch is not opened');
  assert.equal((await ask('/', {host: 'evil.example'})).status, 403, 'wrong Host refused');
  assert.equal((await ask('/index.html', {method: 'POST', body: 'x'})).status, 405);
  for (const path of ['/.git/config', '/%2e%2e/package.json', '/..%2fpackage.json', '/../server/api.js', '/README.md', '/dist'])
    assert.notEqual((await ask(path)).status, 200, `${path} must not be served`);
  const board = JSON.parse((await ask('/api/leaderboard')).text); assert.equal(board.version, 'v22-1');
  assert.equal(JSON.parse((await ask('/api/leaderboard?season=v21')).text).version, 'v21-1', 'the Season 2 archive stays readable');
  assert.equal((await ask('/api/runs', {method: 'POST', body: '{}', type: 'application/json'})).status, 409, 'an old Season 2 page (no ?season) cannot open a ranked voyage');
  const ticket = JSON.parse((await ask('/api/runs?season=v22', {method: 'POST', body: '{}', type: 'application/json'})).text);
  assert.equal(ticket.version, 'v22-replay-1'); assert.equal(ticket.boardVersion, 'v22-1');
  assert.equal((await ask('/api/runs?season=v21', {method: 'POST', body: '{}', type: 'application/json'})).status, 409, 'no new Season 2 tickets once Season 3 is active');
  const bad = await ask(`/api/runs/${ticket.id}/submit`, {method: 'POST', type: 'application/json', body: JSON.stringify({token: ticket.token, name: 'Captain Test', replay: {version: 'v22-replay-1', events: [['x']]}})});
  assert.equal(bad.status, 422, 'an invalid replay is refused');
  const wrong = await ask(`/api/runs/${ticket.id}/submit`, {method: 'POST', type: 'application/json', body: JSON.stringify({token: 'nope', name: 'Captain Test', replay: {version: 'v22-replay-1', events: [[1, 0, 0, 0, 0]]}})});
  assert.ok(wrong.status >= 400 && wrong.status < 500, 'a wrong token is refused');
  console.log('PASS: RC server: dist only with a local-test label, Host checked, real API with Season 3 active, archive readable, no v21 tickets, bad replays and tokens refused');
} finally { child.kill(); }
