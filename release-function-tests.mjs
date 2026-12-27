// The deployed function: Season 3 ranking is open by default, SN_SEASON3 can still switch it off, and a voyage goes
// all the way through the real Supabase adapter (HTTP faked at the database's edge) under the Season 3 board.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import * as R3 from './dist/season3-replay.js';
import {voyage} from './season3-simulate.mjs';
Object.assign(process.env, {SUPABASE_URL: 'https://db.example', SUPABASE_SECRET_KEY: 'sb_secret_test-only', LEADERBOARD_RATE_SALT: 'test-only-salt-abcdefghijklmnopqrstuvwxyz'});
delete process.env.SN_SEASON3;
const calls = []; let run = null;
globalThis.fetch = async (url, {body}) => {
  const rpc = /rpc\/sn_(\w+)$/.exec(url)[1], args = JSON.parse(body); calls.push([rpc, args]);
  const reply = {rate: () => true, create_run: () => { run = {...args.p_run, created_at: new Date(Date.now() - 20 * 60000).toISOString(), expires_at: new Date(Date.now() + 600000).toISOString(), submitted: false}; return run; },
    get_run: () => run, board: () => ({version: args.p_version, total: 0, entries: []}), submit: () => ({rank: 1, entry: {score: args.p_submission.result.total}})}[rpc]();
  return new Response(JSON.stringify(reply));
};
const load = async tag => { const m = await import(`./netlify/functions/leaderboard.mjs?${tag}`); return async (path, body) => { const r = await m.default(new Request(`https://game.example${path}`, {method: body ? 'POST' : 'GET', headers: {'content-type': 'application/json'}, ...(body ? {body: JSON.stringify(body)} : {})}), {ip: '192.0.2.1'}); return {status: r.status, data: await r.json()}; }; };
let call = await load('release');
for (const [q, v] of [['', 'v22-1'], ['?season=v22', 'v22-1'], ['?season=v21', 'v21-1'], ['?season=v20', 'v20-1']]) assert.equal((await call(`/api/leaderboard${q}`)).data.version, v);
assert.equal((await call('/api/runs', {})).status, 409, 'an old Season 2 page cannot open a ranked voyage');
const ticket = (await call('/api/runs?season=v22', {})).data; assert.equal(ticket.boardVersion, 'v22-1'); assert.equal(run.token_hash, createHash('sha256').update(ticket.token).digest('hex'));
const events = [], sailed = voyage({variant: 'D', seed: ticket.seed, fps: 30, boost: 'missile', events, startBoostCharges: 0});
const saved = await call(`/api/runs/${ticket.id}/submit`, {token: ticket.token, name: 'Captain Test', replay: {version: R3.REPLAY_VERSION, events}});
assert.equal(saved.status, 200, JSON.stringify(saved.data)); assert.equal(saved.data.entry.score, sailed.result.total);
const sent = calls.findLast(c => c[0] === 'submit')[1].p_submission; assert.equal(sent.board_version, 'v22-1'); assert.equal(sent.result.total, sailed.result.total);
process.env.SN_SEASON3 = 'off'; call = await load('rollback');
assert.equal((await call('/api/leaderboard')).data.version, 'v21-1'); assert.equal((await call('/api/runs?season=v22', {})).status, 409);
console.log('PASS: deployed function: Season 3 live by default, both archives readable, a voyage is saved to v22-1 through the Supabase adapter, SN_SEASON3=off restores Season 2');
