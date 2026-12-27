/**
 * In-memory leaderboard store for local release-candidate testing only (tools/season3/rc-server.mjs and tests).
 * It implements the five RPCs of server/store.js with the same rules as supabase/migrations/202611050001:
 * per-run token hash, version and board-version match, one row per run, digest idempotency, expiry, the
 * sn_entries limits (health 0-2, score 0-100000, time 0-600, name 1-24), and the same ranking order.
 * Nothing is written to disk and nothing leaves the process. Never imported by the Netlify function.
 */
import {StoreError} from '../../server/store.js';

export function createMemoryStore({now = () => Date.now(), log = () => {}} = {}) {
  const runs = new Map(), entries = new Map(), buckets = new Map();
  const ranked = version => [...entries.values()].filter(e => e.version === version)
    .sort((a, b) => b.score - a.score || a.time - b.time || b.health - a.health || a.submittedAt.localeCompare(b.submittedAt) || a.id.localeCompare(b.id))
    .map((e, i) => ({...e, rank: i + 1}));
  const view = ({verified, ...e}) => e;
  const board = version => { const all = ranked(version); return {version, total: all.length, entries: all.slice(0, 100).map(view)}; };
  return {
    runs, entries,
    async rate(key, scope, limit, seconds) {
      if (!/^[0-9a-f]{64}$/.test(key) || limit < 1 || seconds < 1) return false;
      const id = `${key}:${scope}:${Math.floor(now() / 1000 / seconds)}`, n = Math.min((buckets.get(id) || 0) + 1, limit + 1);
      buckets.set(id, n); return n <= limit;
    },
    async create(r) {
      if (runs.has(r.id)) throw new StoreError('unavailable');
      const row = {...r, created_at: new Date(now()).toISOString(), expires_at: new Date(now() + 30 * 60000).toISOString(), digest: null, submitted: false};
      runs.set(r.id, row); return {id: row.id, created_at: row.created_at, expires_at: row.expires_at};
    },
    async get(id) { const r = runs.get(id); return r ? {...r} : null; },
    async board(version) { return board(version); },
    async submit(p) {
      const r = runs.get(p.id);
      if (!r) throw new StoreError('missing');
      if (r.token_hash !== p.token_hash) throw new StoreError('token');
      if (r.version !== p.version || r.board_version !== p.board_version) throw new StoreError('version');
      if (r.submitted) { if (r.digest !== p.digest) throw new StoreError('conflict'); }
      else {
        if (Date.parse(r.expires_at) < now()) throw new StoreError('expired');
        const s = p.result;
        if (s.time > (now() - Date.parse(r.created_at)) / 1000 + 5) throw new StoreError('too_fast');
        if (!(Number.isInteger(s.total) && s.total >= 0 && s.total <= 100000 && s.time >= 0 && s.time <= 600 && Number.isInteger(s.health) && s.health >= 0 && s.health <= 2 &&
          ['won', 'lost'].includes(s.status) && p.name.length >= 1 && p.name.length <= 24)) throw new StoreError('unavailable');   // a check constraint would reject the row
        entries.set(r.id, {id: r.id, name: p.name, score: s.total, total: s.total, time: s.time, health: s.health, status: s.status, version: r.board_version, submittedAt: new Date(now()).toISOString(), verified: p.verified_run});
        r.submitted = true; r.digest = p.digest;
        log(`saved ${r.board_version} ${s.status} ${s.total} pts in ${s.time.toFixed(1)} s`);
      }
      const all = ranked(r.board_version), entry = all.find(e => e.id === r.id);
      return {entry: view(entry), rank: entry.rank, board: board(r.board_version), verifiedRun: entry.verified};
    },
  };
}
