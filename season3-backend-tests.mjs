// Season 3 backend (M7): v22 replay, season routing in the server, cross-season isolation, cutover, queued Season 2 voyages.
// Everything runs against an in-memory store that applies the same checks as supabase sn_submit / sn_board. No network.
import assert from 'node:assert/strict';
import {createApi, BOARD_VERSION, SEASON3_BOARD_VERSION, season3Mode} from './server/api.js';
import {StoreError} from './server/store.js';
import * as S2 from './dist/logic.js';
import * as S3 from './dist/season3-logic.js';
import * as R2 from './dist/replay.js';
import * as R3 from './dist/season3-replay.js';
import {scoreRun} from './dist/scoring.js';
import {voyage} from './season3-simulate.mjs';
import {Season3LeaderboardClient} from './dist/season3-leaderboard-client.js';
const pass = name => console.log(`PASS: ${name}`);
const clone = v => JSON.parse(JSON.stringify(v));

// 1. Versions.
assert.equal(R3.REPLAY_VERSION, 'v22-replay-2'); assert.equal(R3.BOARD_VERSION, 'v22-1'); assert.equal(SEASON3_BOARD_VERSION, 'v22-1');
assert.equal(R2.REPLAY_VERSION, 'v21-replay-1'); assert.equal(BOARD_VERSION, 'v21-1');
assert.deepEqual(R3.SEASON3_RULES, {mines: true, storedBoost: true, startBoostCharges: 0});
for (const [v, m] of [[undefined, 'off'], ['', 'off'], ['on', 'off'], ['ACTIVE', 'off'], ['preview', 'preview'], ['active', 'active']]) assert.equal(season3Mode({SN_SEASON3: v}), m);
pass('versions: Season 3 v22-1 / v22-replay-2, Season 2 v21-1 / v21-replay-1; the server switch is off unless set exactly');

// 2. Deterministic Season 3 replay: recorded voyages (mines, boosts, interceptions) reproduce exactly and score identically.
const recorded = [];
{
  let mines = 0, boosts = 0, won = 0, lost = 0;
  for (const seed of [0, 1, 7, 42, 99, 1234567, 4294967295]) for (const fps of [20, 30, 60, 144]) for (const boost of ['missile', 'field', 'early']) for (const style of [{}, {ignoreMines: true}]) {
    const events = [], {run, result} = voyage({variant: 'D', seed, fps, boost, style, events, startBoostCharges: 0});
    if (!['won', 'lost'].includes(run.state)) continue;
    const replay = {version: R3.REPLAY_VERSION, events: clone(events)}, again = R3.replayRun(seed, replay);
    assert.deepEqual(again.run, run, `seed ${seed} at ${fps} fps diverged`); assert.deepEqual(again.result, result); assert.deepEqual(again.result, scoreRun(run));
    mines += run.minesHit; boosts += run.boostsUsed; run.state === 'won' ? won++ : lost++;
    if (recorded.length < 6 || run.minesHit && !recorded.some(r => r.run.minesHit)) recorded.push({seed, replay, run, result});
  }
  assert(mines > 0 && boosts > 0 && won > 0 && lost > 0, `coverage: ${mines} mine hits, ${boosts} boosts, ${won} won, ${lost} lost`);
  pass(`Season 3 replay: ${won + lost} recorded voyages (${won} won, ${lost} lost, ${mines} mine hits, ${boosts} boosts) reproduce exactly with the same score`);
}

// 3. Impossible and invalid Season 3 replays are refused.
{
  const {seed, replay} = recorded.find(r => r.replay.events.some(e => e[0] === 'b'));
  const bad = events => () => R3.replayRun(seed, {version: R3.REPLAY_VERSION, events});
  assert.throws(bad([['b'], ...replay.events]), /Impossible boost/, 'no boost before a crate: every voyage starts with zero charges');
  const first = replay.events.findIndex(e => e[0] === 'b');
  assert.throws(bad([...replay.events.slice(0, first + 1), ['b'], ...replay.events.slice(first + 1)]), /Impossible boost/, 'no second boost while one runs');
  const extra = clone(replay.events); extra.splice(first, 0, ...Array(3).fill(['b'])); assert.throws(bad(extra), /Impossible boost/, 'more taps than stored charges');
  assert.throws(bad([['x'], ...replay.events]), /Invalid frame controls/); assert.throws(bad([['b', 1]]), /Invalid frame controls/);
  assert.throws(bad([[.051, 1, 0]]), /Invalid frame controls/); assert.throws(bad([[.05, 1.01, 0]]), /Invalid frame controls/); assert.throws(bad([[.05, NaN, 0]]), /Invalid frame controls/);
  assert.throws(bad(replay.events.slice(0, 50)), /has not ended/); assert.throws(bad([...replay.events, [.05, 1, 0]]), /follow a finished voyage/);
  assert.throws(() => R3.replayRun(seed, {...replay, version: R2.REPLAY_VERSION}), /Unsupported/); assert.throws(() => R2.replayRun(seed, replay), /Unsupported/);
  assert.throws(() => R3.replayRun(-1, replay), /seed/); assert.throws(() => R3.replayRun(seed, {version: R3.REPLAY_VERSION, events: []}), /Unsupported/);
  // A Season 3 voyage cannot be passed off as Season 2 by relabelling it: the 'b' event does not exist there.
  assert.throws(() => R2.replayRun(seed, {version: R2.REPLAY_VERSION, events: replay.events}), /Invalid frame controls/);
  pass('Season 3 replay refuses boosts without a charge, during a boost or beyond the stored charges, bad controls, unfinished or overlong voyages and the other season\'s version');
}

// 4. Mines are validated by the replay itself: moving through the field differently changes the outcome, nothing is taken from the client.
{
  const hit = recorded.find(r => r.run.minesHit > 0); assert(hit, 'a recorded voyage hit a mine');
  const again = R3.replayRun(hit.seed, clone(hit.replay)); assert.equal(again.run.minesHit, hit.run.minesHit); assert.equal(again.run.lastHit === 'mine' || again.run.minesHit > 0, true);
  // Same inputs with the mines removed: the Season 2 rules alone give a different hull record, so mine hits come from the server's own simulation.
  let mineless = S3.createRun({supportSeed: hit.seed, season3: {...R3.SEASON3_RULES, mines: false}});
  for (const e of hit.replay.events) { if (e[0] === 'b') S3.activateBoost(mineless); else if (e[0] === 'i') S3.fireIntercept(mineless); else S3.stepRun(mineless, {throttle: e[1], steer: e[2]}, e[0]); if (!['playing', 'docking'].includes(mineless.state)) break; }
  assert.notDeepEqual([mineless.hits, mineless.health, mineless.state, mineless.time], [hit.run.hits, hit.run.health, hit.run.state, hit.run.time]);
  pass(`mines: a voyage with ${hit.run.minesHit} mine hit(s) replays to the same hits; the same inputs without the field give a different result`);
}

// 5. Server harness: an in-memory store that enforces what sn_submit and sn_board enforce, per board version.
function harness(env = {}) {
  let clock = Date.parse('2027-01-10T00:00:00Z');
  const runs = new Map(), entries = new Map(), counts = new Map(), boardsRead = [];
  const board = version => { const sorted = [...entries.values()].filter(e => e.version === version).sort((a, b) => b.score - a.score || a.time - b.time || b.health - a.health || a.submittedAt.localeCompare(b.submittedAt) || a.id.localeCompare(b.id)).map((e, i) => ({...e, rank: i + 1})); return {entries: sorted.slice(0, 100), total: sorted.length, version}; };
  const store = {
    async rate(key, scope, limit, seconds) { const b = `${key}:${scope}:${Math.floor(clock / 1000 / seconds)}`; const n = (counts.get(b) || 0) + 1; counts.set(b, n); return n <= limit; },
    async create(r) { runs.set(r.id, {...r, submitted: false}); return r; },
    async get(id) { return runs.get(id) || null; },
    async board(version) { boardsRead.push(version); return board(version); },
    async submit(p) {
      const r = runs.get(p.id);
      if (r.token_hash !== p.token_hash) throw new StoreError('token');
      if (r.version !== p.version || r.board_version !== p.board_version) throw new StoreError('version');
      if (r.submitted && r.digest !== p.digest) throw new StoreError('conflict');
      if (!r.submitted) {
        if (Date.parse(r.expires_at) < clock) throw new StoreError('expired');
        const s = p.result; assert(s.health >= 0 && s.health <= 2 && s.total >= 0 && s.total <= 100000 && s.time <= 600, 'fits the existing sn_entries constraints');
        r.submitted = true; r.digest = p.digest;
        entries.set(r.id, {id: r.id, name: p.name, score: s.total, total: s.total, time: s.time, health: s.health, status: s.status, submittedAt: new Date(clock).toISOString(), version: r.board_version, verified: p.verified_run});
      }
      const b = board(r.board_version), entry = b.entries.find(e => e.id === r.id);
      return {entry, rank: entry.rank, board: b, verifiedRun: entries.get(r.id).verified};
    },
  };
  const api = mode => createApi({store, env: {LEADERBOARD_RATE_SALT: 'test-only-salt-abcdefghijklmnopqrstuvwxyz', ...env, ...(mode ? {SN_SEASON3: mode} : {})}, now: () => clock});
  let handle = api(env.SN_SEASON3);
  const call = async (path, method = 'GET', body) => {
    const response = await handle(new Request(`https://game.example${path}`, {method, ...(body === undefined ? {} : {body: JSON.stringify(body)}), headers: {'content-type': 'application/json'}}), {ip: '192.0.2.7'});
    return {status: response.status, data: await response.json()};
  };
  return {call, runs, entries, boardsRead, store, advance: ms => clock += ms, switchTo: mode => { handle = api(mode); }};
}
const ticket = async (h, q = '') => (await h.call(`/api/runs${q}`, 'POST')).data;
const submit = (h, c, replay, extra = {}) => h.call(`/api/runs/${c.id}/submit`, 'POST', {token: c.token, name: 'Captain Test', replay, ...extra});
function lostS2(seed) { const run = S2.createRun({supportSeed: seed}), events = []; for (let i = 0; i < 12000 && !['lost', 'won'].includes(run.state); i++) { events.push([.05, 1, 0]); S2.stepRun(run, {throttle: 1, steer: 0}, .05); } return {version: R2.REPLAY_VERSION, events}; }
function s3Voyage(seed) { const events = []; const {run} = voyage({variant: 'D', seed, fps: 30, boost: 'missile', events, startBoostCharges: 0}); return {replay: {version: R3.REPLAY_VERSION, events}, run}; }

// Reproduce a real route without editing the ship, drones, mine layout or damage timers.
{
  const h = harness({SN_SEASON3: 'active'});
  const current = await ticket(h, '?season=v22'), old = await ticket(h, '?season=v22');
  h.runs.get(old.id).version = R3.PREVIOUS_REPLAY_VERSION;
  const r = S3.createRun({supportSeed: current.seed, season3: R3.SEASON3_RULES});
  const events = [];
  for (let frame = 0; frame < 1500 && r.state === 'playing'; frame++) {
    if (!r.intercepted.length && S3.selectInterceptTarget(r) === 9 && S3.fireIntercept(r)) events.push(['i']);
    const throttle = frame < 2 ? 0 : 1;
    events.push([1/30, throttle, 0]);
    S3.stepRun(r, {throttle, steer: 0}, 1/30);
  }
  assert.deepEqual([r.state, r.lastHit, r.health, r.hits, r.minesHit], ['lost', 'mine', 0, 2, 1]);
  const replay = {version: current.version, events};
  const legacy = {version: R3.PREVIOUS_REPLAY_VERSION, events};
  assert.throws(() => R3.replayRun(old.seed, legacy), /has not ended/);
  h.advance(300000);
  assert.equal((await submit(h, current, legacy)).status, 409);
  assert.equal((await submit(h, old, replay)).status, 409);
  const saved = await submit(h, current, replay);
  assert.equal(saved.status, 200);
  assert.equal(saved.data.entry.score, scoreRun(r).total);
  assert.equal(saved.data.verifiedRun.health, 0);
  assert.equal((await submit(h, current, replay)).status, 200);
  assert.equal(h.entries.size, 1);
  const older = S3.createRun({supportSeed: old.seed, season3: R3.SEASON3_RULES});
  const previous = {version: R3.PREVIOUS_REPLAY_VERSION, events: []};
  for (let i = 0; i < 9000 && older.state === 'playing'; i++) {
    const e = events[i] ?? [1/30, 1, 0];
    previous.events.push(e);
    if (e[0] === 'i') S3.fireIntercept(older);
    else S3.stepRun(older, {throttle: e[1], steer: e[2]}, e[0], true);
  }
  assert.equal(older.state, 'lost');
  assert.equal(older.minesTriggered, 1);
  assert.equal(older.minesHit, 0);
  const fetcher = async (url, opts) => {
    const reply = await h.call(url, opts.method, JSON.parse(opts.body));
    return new Response(JSON.stringify(reply.data), {status: reply.status});
  };
  old.version = R3.PREVIOUS_REPLAY_VERSION;
  const outbox = {
    list: async () => [{id: old.id, challenge: old, body: {token: old.token, name: 'Old voyage', replay: previous}}],
    delete: async id => assert.equal(id, old.id),
  };
  const client = new Season3LeaderboardClient({fetcher, outbox, wait: async () => {}});
  const [retry] = await client.retryPending();
  assert.equal(retry?.status, 'fulfilled');
  assert.equal(retry.value.entry.score, scoreRun(older).total);
  assert.equal(h.entries.size, 2);
  pass('Drone then mine: new ticket sinks, old ticket sails on, saved scores and retry agree');
}

// 6. Off (production today, and the default): exactly the Season 2 service; Season 3 refused everywhere.
{
  const h = harness();
  const c = await ticket(h); assert.equal(c.boardVersion, 'v21-1'); assert.equal(c.version, 'v21-replay-1');
  assert.equal((await ticket(h, '?season=v21')).boardVersion, 'v21-1'); assert.equal((await ticket(h, '?season=xyz')).boardVersion, 'v21-1', 'unknown season parameter ignored, as before');
  let r = await h.call('/api/runs?season=v22', 'POST'); assert.equal(r.status, 409); assert.equal(r.data.error.code, 'season');
  r = await h.call('/api/leaderboard?season=v22'); assert.equal(r.status, 404); assert.equal(r.data.error.code, 'season');
  for (const [q, v] of [['', 'v21-1'], ['?season=v21', 'v21-1'], ['?season=v20', 'v20-1'], ['?season=constructor', 'v21-1'], ['?season=__proto__', 'v21-1']]) assert.equal((await h.call(`/api/leaderboard${q}`)).data.version, v, q);
  // A Season 3 ticket planted in storage (e.g. after switching preview off) is refused: the season is closed.
  h.runs.set('00000000-0000-4000-8000-000000000022', {...h.runs.get(c.id), id: '00000000-0000-4000-8000-000000000022', version: R3.REPLAY_VERSION, board_version: 'v22-1'});
  const {replay} = s3Voyage(h.runs.get(c.id).seed); h.advance(600000);
  r = await submit(h, {id: '00000000-0000-4000-8000-000000000022', token: c.token}, replay); assert.equal(r.status, 409); assert.equal(r.data.error.code, 'version');
  assert.equal((await submit(h, c, lostS2(c.seed))).status, 200); assert.equal(h.entries.size, 1);
  pass('off: Season 2 tickets and boards exactly as before; Season 3 tickets, board and submissions refused');
}

// 7. Preview: Season 2 stays live and default; Season 3 tickets on request; each voyage lands only on its own board.
{
  const h = harness({SN_SEASON3: 'preview'});
  const c2 = await ticket(h), c3 = await ticket(h, '?season=v22');
  assert.deepEqual([c2.boardVersion, c2.version, c3.boardVersion, c3.version], ['v21-1', 'v21-replay-1', 'v22-1', 'v22-replay-2']);
  const v3 = s3Voyage(c3.seed), expected = R3.replayRun(c3.seed, clone(v3.replay)).result; h.advance(600000);
  // Cross-season: neither replay is accepted on the other season's ticket.
  let r = await submit(h, c2, v3.replay); assert.equal(r.status, 409, 'Season 3 replay on a Season 2 ticket');
  r = await submit(h, c3, lostS2(c3.seed)); assert.equal(r.status, 409, 'Season 2 replay on a Season 3 ticket');
  r = await submit(h, c3, {...v3.replay, version: R2.REPLAY_VERSION}); assert.equal(r.status, 409, 'relabelled Season 3 replay');
  // Authoritative score: forged fields ignored.
  r = await submit(h, c3, v3.replay, {score: 99999, total: 99999, status: 'won', health: 2});
  assert.equal(r.status, 200); assert.equal(r.data.entry.score, expected.total); assert.equal(r.data.entry.version, 'v22-1'); assert.equal(r.data.board.version, 'v22-1');
  assert.deepEqual(Object.keys(r.data.verifiedRun).slice(-3), ['minesHit', 'boostsUsed', 'boostChargesCollected']); assert.equal(r.data.verifiedRun.boostsUsed, v3.run.boostsUsed);
  // Exact retry returns the same row; a changed payload conflicts; one row only.
  const again = await submit(h, c3, v3.replay); assert.equal(again.status, 200); assert.equal(again.data.entry.id, c3.id);
  const changed = clone(v3.replay); changed.events[3][2] = .2; assert.equal((await submit(h, c3, changed)).status, 409);
  assert.equal((await submit(h, c2, lostS2(c2.seed))).status, 200);
  const b21 = (await h.call('/api/leaderboard')).data, b22 = (await h.call('/api/leaderboard?season=v22')).data;
  assert.deepEqual([b21.version, b21.total, b21.entries[0].id], ['v21-1', 1, c2.id]); assert.deepEqual([b22.version, b22.total, b22.entries[0].id], ['v22-1', 1, c3.id]);
  // Impossible boost and invalid data on a Season 3 ticket: 422, nothing stored.
  const c3b = await ticket(h, '?season=v22'), v3b = s3Voyage(c3b.seed); h.advance(600000);
  assert.equal((await submit(h, c3b, {...v3b.replay, events: [['b'], ...v3b.replay.events]})).status, 422);
  assert.equal((await submit(h, c3b, {...v3b.replay, events: v3b.replay.events.slice(0, 40)})).status, 422);
  assert.equal((await submit(h, c3b, {...v3b.replay, events: [[.06, 1, 0]]})).status, 422);
  assert.equal(h.entries.size, 2);
  // Wall clock: a Season 3 voyage longer than the time since its ticket is refused.
  const c3c = await ticket(h, '?season=v22'), v3c = s3Voyage(c3c.seed); h.advance(Math.max(0, v3c.run.time * 1000 - 10000));
  r = await submit(h, c3c, v3c.replay); assert.equal(r.status, 422); assert.equal(r.data.error.code, 'too_fast');
  // Expiry: an unsubmitted Season 3 ticket expires after 30 minutes.
  h.advance(1800001); assert.equal((await submit(h, c3c, v3c.replay)).status, 410);
  pass('preview: Season 2 default and live; Season 3 on request; no cross-season submission; authoritative score; retry, conflict, impossible boost, too fast and expiry handled');
}

// 8. Cutover to active: Season 3 is the live board; Season 2 read-only; a Season 2 ticket opened before keeps working for its lifetime.
{
  const h = harness({SN_SEASON3: 'preview'});
  const before = await ticket(h), late = await ticket(h), replay = lostS2(before.seed);
  h.advance(10 * 60000); h.switchTo('active');
  let r = await h.call('/api/runs', 'POST'); assert.equal(r.status, 409); assert.equal(r.data.error.code, 'season', 'an old Season 2 page cannot open a new ranked voyage');
  r = await h.call('/api/runs?season=v21', 'POST'); assert.equal(r.status, 409);
  const c3 = await ticket(h, '?season=v22'); assert.equal(c3.boardVersion, 'v22-1');
  r = await submit(h, before, replay); assert.equal(r.status, 200, 'pre-cutover Season 2 ticket still submittable'); assert.equal(r.data.entry.version, 'v21-1');
  h.advance(25 * 60000); r = await submit(h, late, lostS2(late.seed)); assert.equal(r.status, 410, 'and only for its documented 30 minutes');
  assert.equal((await submit(h, before, replay)).status, 200, 'an accepted Season 2 voyage stays retryable after expiry');
  assert.equal((await h.call('/api/leaderboard')).data.version, 'v22-1'); assert.equal((await h.call('/api/leaderboard?season=v21')).data.total, 1); assert.equal((await h.call('/api/leaderboard?season=v20')).data.version, 'v20-1');
  assert.equal((await h.call('/api/leaderboard')).data.total, 0, 'the Season 2 voyage is not on the Season 3 board');
  pass('active: Season 3 live and default, Season 2 closed for new tickets but readable, pre-cutover Season 2 tickets valid for their 30 minutes, archives readable');
}

// 9. The Season 3 browser client: asks for v22, refuses anything else, and sends queued Season 2 voyages left in the shared outbox.
{
  const h = harness({SN_SEASON3: 'preview'});
  const fetcher = async (url, opts) => { const response = await h.call(url, opts.method || 'GET', opts.body ? JSON.parse(opts.body) : undefined); return new Response(JSON.stringify(response.data), {status: response.status}); };
  const queued = await ticket(h); const stored = new Map([[queued.id, {id: queued.id, challenge: queued, body: {token: queued.token, name: 'Old Season 2 tab', replay: lostS2(queued.seed)}}]]);
  stored.set('junk', {id: 'junk', challenge: {id: 'junk'}, body: {token: 'x', replay: {version: 's3-proto-replay-1'}}});
  const outbox = {list: async () => [...stored.values()], put: async item => { stored.set(item.challenge.id, {...item, id: item.challenge.id}); }, delete: async id => { stored.delete(id); }};
  const client = new Season3LeaderboardClient({fetcher, outbox, wait: async () => {}});
  const c = await client.begin(); assert.equal(c.boardVersion, 'v22-1'); assert.equal(c.version, 'v22-replay-2');
  h.advance(600000); const results = await client.retryPending();
  assert.equal(results.length, 1, 'only valid Season 2 / Season 3 items are restored'); assert.equal(results[0].status, 'fulfilled'); assert.equal(results[0].value.entry.version, 'v21-1');
  assert(!stored.has(queued.id), 'acknowledged voyage removed from the outbox');
  const v = s3Voyage(c.seed); h.advance(600000); const item = client.queue(c, 'Captain RC', v.replay); const res = await client.submit(item);
  assert.equal(res.entry.version, 'v22-1'); assert.equal((await client.board()).version, 'v22-1'); assert.equal((await client.board({season: 'v21'})).version, 'v21-1'); assert.equal((await client.board({archive: true})).version, 'v20-1');
  const off = harness(), offClient = new Season3LeaderboardClient({fetcher: async (url, opts) => { const r = await off.call(url, opts.method || 'GET'); return new Response(JSON.stringify(r.data), {status: r.status}); }, outbox, wait: async () => {}});
  assert.equal(await offClient.begin(), null, 'with Season 3 off the client falls back to practice: it never accepts a Season 2 ticket');
  pass('client: v22 tickets only, practice when the season is closed, queued Season 2 voyages from the shared outbox sent to their own board');
}
