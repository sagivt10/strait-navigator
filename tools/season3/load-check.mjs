/**
 * Bounded local capacity check of the ranking service: the real server/api.js over HTTP on loopback, with the in-memory test store.
 * Nothing leaves this Mac, no database, no credentials. It measures this code on this machine, not Netlify or Supabase.
 *   node tools/season3/load-check.mjs [seconds per step]
 * Every "player" has its own address, opens a ticket, submits a genuine voyage for it (some twice, as a retry does) and reads the board.
 */
import http from 'node:http';
import {fork} from 'node:child_process';
import {performance} from 'node:perf_hooks';

if (process.argv[2] === 'serve') {
  const {createApi} = await import('../../server/api.js'), {createMemoryStore} = await import('./memory-store.mjs');
  let skew = 0; const now = () => Date.now() + skew, store = createMemoryStore({now}), api = createApi({store, now, env: {LEADERBOARD_RATE_SALT: 'l'.repeat(40), SN_SEASON3: 'active'}});
  const server = http.createServer(async (req, res) => {
    const chunks = []; for await (const c of req) chunks.push(c);
    const {'x-test-player': ip = 'unknown', host} = req.headers;
    const r = await api(new Request(`http://${host}${req.url}`, {method: req.method, headers: {'content-type': req.headers['content-type'] || 'text/plain'}, ...(req.method === 'POST' ? {body: Buffer.concat(chunks), duplex: 'half'} : {})}), {ip});
    res.writeHead(r.status, Object.fromEntries(r.headers)); res.end(await r.text());
  }).listen(0, '127.0.0.1', () => process.send({port: server.address().port}));
  let peak = 0; const timer = setInterval(() => { peak = Math.max(peak, process.memoryUsage().rss); }, 100); timer.unref();
  process.on('message', m => { if (m.skew) { skew = m.skew; process.send({ok: 1}); } if (m.report) { const cpu = process.cpuUsage(), out = {rss: process.memoryUsage().rss, peak, cpu: (cpu.user + cpu.system) / 1000, runs: store.runs.size, entries: store.entries.size}; peak = 0; process.send(out); } });
} else {
  const {voyage} = await import('../../season3-simulate.mjs'), seconds = Number(process.argv[2] || 4), LEVELS = [1, 10, 50, 100, 200];
  const child = fork(import.meta.filename, ['serve']), ask = m => new Promise(r => { child.once('message', r); if (m) child.send(m); }), {port} = await ask();
  const agent = new http.Agent({keepAlive: true, maxSockets: 400});
  const call = (method, path, player, body) => new Promise((ok, no) => { const t = performance.now(), req = http.request({agent, port, host: '127.0.0.1', method, path, headers: {'x-test-player': player, ...(body ? {'content-type': 'application/json', 'content-length': Buffer.byteLength(body)} : {})}}, res => { const c = []; res.on('data', x => c.push(x)); res.on('end', () => ok({status: res.statusCode, ms: performance.now() - t, body: Buffer.concat(c).toString()})); }); req.on('error', no); req.end(body); });
  // Genuine voyages, one per ticket. The test clock then moves on ten minutes, so the server's wall-clock rule sees honest times.
  const NEED = 900, ready = [], t0 = performance.now();
  for (let i = 0; i < NEED; i++) { const ticket = JSON.parse((await call('POST', '/api/runs?season=v22', `maker-${i >> 6}`)).body), events = []; const sailed = voyage({variant: 'D', seed: ticket.seed, events}); const run = sailed.run ?? sailed; if (!['won', 'lost'].includes(run.state)) continue; ready.push({id: ticket.id, body: JSON.stringify({token: ticket.token, name: `Captain ${i}`, replay: {version: ticket.version, events}})}); }
  const sizes = ready.map(r => r.body.length).sort((a, b) => a - b); console.log(`prepared ${ready.length} genuine voyages in ${((performance.now() - t0) / 1000).toFixed(1)} s; request size median ${(sizes[sizes.length >> 1] / 1024).toFixed(0)} KB, largest ${(sizes.at(-1) / 1024).toFixed(0)} KB`); await ask({skew: 600000}); await ask({report: 1});
  const pick = (a, q) => a.length ? a[Math.min(a.length - 1, Math.floor(a.length * q))].toFixed(1) : '-'; let used = 0, accepted = 0, repeats = 0, wrong = 0;
  for (const [at, level] of LEVELS.entries()) { const budget = Math.floor(ready.length * (at + 1) / LEVELS.length); // the same number of voyages at every level
    const lat = {board: [], ticket: [], submit: []}, errors = {}, end = performance.now() + seconds * 1000, before = await ask({report: 1}), start = performance.now();
    await Promise.all(Array.from({length: level}, async (_, w) => { for (let k = 0; performance.now() < end; k++) {
      const player = `p-${level}-${w}-${k >> 5}`, step = k % 6, kind = step === 2 && used < budget ? 'submit' : step === 1 ? 'ticket' : 'board'; let r;
      if (kind === 'submit') { const v = ready[used++]; r = await call('POST', `/api/runs/${v.id}/submit`, player, v.body); if (r.status === 200) accepted++;
        if (used % 5 === 0) { const again = await call('POST', `/api/runs/${v.id}/submit`, player, v.body); repeats++; if (again.status !== 200 || JSON.parse(again.body).entry.id !== v.id) wrong++; } }
      else r = await call(kind === 'ticket' ? 'POST' : 'GET', kind === 'ticket' ? '/api/runs?season=v22' : '/api/leaderboard', player);
      lat[kind].push(r.ms); if (r.status >= 400) errors[r.status] = (errors[r.status] || 0) + 1; } }));
    const took = (performance.now() - start) / 1000, after = await ask({report: 1}), n = Object.values(lat).reduce((a, b) => a + b.length, 0); for (const a of Object.values(lat)) a.sort((x, y) => x - y);
    console.log(`${String(level).padStart(3)} at once: ${(n / took).toFixed(0)} requests/s | p50/p95 ms: board ${pick(lat.board, .5)}/${pick(lat.board, .95)}, ticket ${pick(lat.ticket, .5)}/${pick(lat.ticket, .95)}, submit ${pick(lat.submit, .5)}/${pick(lat.submit, .95)} (${lat.submit.length}) | errors ${JSON.stringify(errors)} | server CPU ${((after.cpu - before.cpu) / took / 10).toFixed(0)}%, memory ${(after.peak / 1e6).toFixed(0)} MB`);
  }
  // The largest replay the service accepts (100,000 events, 600 s of sailing): how long one of them keeps the server busy.
  const {MAX_REPLAY_EVENTS} = await import('../../dist/replay.js'), {replayRun} = await import('../../dist/season3-replay.js'), big = {version: 'v22-replay-1', events: Array.from({length: MAX_REPLAY_EVENTS}, () => [.0059, 0, 0])}, b0 = performance.now(); let verdict = 'accepted'; try { replayRun(1, big); } catch (e) { verdict = `refused (${e.message})`; }
  console.log(`largest allowed replay (${(JSON.stringify(big).length / 1024).toFixed(0)} KB): ${(performance.now() - b0).toFixed(0)} ms of server work, ${verdict}`);
  const state = await ask({report: 1}), board = JSON.parse((await call('GET', '/api/leaderboard', 'last')).body);
  const sorted = board.entries.every((e, i, a) => e.rank === i + 1 && (!i || a[i - 1].score >= e.score)), ids = new Set(board.entries.map(e => e.id)).size;
  console.log(`consistency: ${accepted} accepted, ${state.entries} stored, board total ${board.total}, ${repeats} repeats sent, ${wrong} wrong; ranks in order ${sorted}, no double rows ${ids === board.entries.length}`);
  const ok = accepted === state.entries && board.total === state.entries && !wrong && sorted; console.log(ok ? 'PASS: data consistent' : 'FAIL: data inconsistent'); child.kill(); agent.destroy(); process.exitCode = ok ? 0 : 1;
}
