// Season 3 prototype autopilot and batch simulation. Local only; nothing is submitted.
//   node season3-simulate.mjs        prints a balance table for variants A-D
import {pilot} from './harder-route-simulate.mjs';
import * as S2 from './dist/logic.js';
import * as S3 from './dist/season3-logic.js';
import {scoreRun} from './dist/scoring.js';

const {MINE_FIELDS, MINE_CONTACT, SHIP_HALF_LENGTH, channelAt} = S3;

/** Open lanes of one row, as offsets from the channel centre: between mines and beside the outer ones. */
export function rowGaps(row, margin = 1.5) {
  const ch = channelAt(row.z), keep = MINE_CONTACT + margin, offsets = [...row.offsets].sort((a, b) => a - b);
  const edges = [-(ch.halfWidth - 3), ...offsets, ch.halfWidth - 3], gaps = [];
  for (let i = 0; i < edges.length - 1; i++) {
    const lo = edges[i] + (i ? keep : 0), hi = edges[i + 1] - (i < edges.length - 2 ? keep : 0);
    if (hi - lo > 1) gaps.push({lo, hi, mid: (lo + hi) / 2});
  }
  return gaps.map(g => ({...g, lo: g.lo + ch.center, hi: g.hi + ch.center, mid: g.mid + ch.center}));
}

/**
 * The Season 2 pilot, plus mines: before each row it aims at the open lane
 * nearest to where it is heading. 'lane' forces 'slalom' (middle gaps) or 'bank'.
 */
export function minePilot(run, style = {}) {
  const base = pilot(run, style);
  if (!run.mines || style.ignoreMines) return base;
  // A live missile warning comes first, as it does for a player: the circle is certain, a mine is avoidable later.
  if (run.missiles.some(m => !m.resolved && m.z < run.z + 15 && m.z > run.z - 100)) return base;
  const rows = MINE_FIELDS.flatMap(f => f.rows).filter(r => r.z < run.z + SHIP_HALF_LENGTH + MINE_CONTACT && run.z - r.z < (style.look ?? 70));
  if (!rows.length) return base;
  const row = rows.sort((a, b) => b.z - a.z)[0], gaps = rowGaps(row);
  let gap;
  if (style.lane === 'bank') gap = run.x < channelAt(row.z).center ? gaps[0] : gaps.at(-1);
  else if (style.lane === 'slalom') gap = gaps.slice(1, -1).sort((a, b) => Math.abs(a.mid - run.x) - Math.abs(b.mid - run.x))[0] || gaps[0];
  else gap = gaps.sort((a, b) => Math.abs(a.mid - run.x) - Math.abs(b.mid - run.x))[0];
  const forward = Math.max(14, run.z - row.z), desired = Math.atan2(-(gap.mid - run.x), forward);
  let error = desired - run.heading; while (error > Math.PI) error -= Math.PI * 2; while (error < -Math.PI) error += Math.PI * 2;
  return {throttle: base.throttle, steer: Math.max(-1, Math.min(1, -error * 3))};
}

/** One voyage. boost: 'none' | 'field' (tap just before the mines) | 'missile' (tap at each missile warning) | 'early'. */
export function voyage({variant = 'D', seed = 0, fps = 60, style = {}, boost = 'missile', startBoostCharges = 0, events = null, limit = 320} = {}) {
  const season3 = {mines: variant === 'B' || variant === 'D', storedBoost: variant === 'C' || variant === 'D', startBoostCharges};
  const L = variant === 'A' ? S2 : S3;
  const run = variant === 'A' ? S2.createRun({supportSeed: seed}) : S3.createRun({supportSeed: seed, season3});
  const dt = 1 / fps, log = events;
  while (['playing', 'docking'].includes(run.state) && run.time < limit) {
    const t = L.selectInterceptTarget(run);
    if (run.z < -1470 && [5, 6].includes(t) && L.fireIntercept(run)) log?.push(['i']);
    if (variant === 'C' || variant === 'D') {
      const warning = run.missiles.some(m => !m.resolved && run.time - m.start < .1);
      const nearField = run.z < S3.MINE_FIELD_SPAN.near + 120 && run.z > S3.MINE_FIELD_SPAN.near + 60;
      const want = boost === 'missile' ? warning : boost === 'field' ? nearField : boost === 'early' ? run.speed > 10 : false;
      if (want && S3.activateBoost(run)) log?.push(['b']);
    }
    const c = (variant === 'A' ? pilot : minePilot)(run, style);
    log?.push([dt, c.throttle, c.steer]);
    L.stepRun(run, c, dt);
  }
  return {run, result: scoreRun(run)};
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const seeds = Array.from({length: 40}, (_, i) => (i * 2654435761) >>> 0), rows = [];
  const cases = [['A', 'none', {}], ['B', 'none', {}], ['B', 'none', {lane: 'slalom'}], ['B', 'none', {lane: 'bank'}], ['B', 'none', {ignoreMines: true}],
    ['C', 'missile', {}], ['C', 'early', {}], ['C', 'none', {}], ['D', 'missile', {}], ['D', 'field', {}], ['D', 'missile', {ignoreMines: true}]];
  for (const [variant, boost, style] of cases) for (const charge of variant === 'C' || variant === 'D' ? [0, 1] : [0]) {
    const out = seeds.map(seed => voyage({variant, seed, boost, style, startBoostCharges: charge}));
    const won = out.filter(o => o.run.state === 'won'), mean = a => a.length ? a.reduce((s, v) => s + v, 0) / a.length : NaN;
    rows.push({variant, boost, style: JSON.stringify(style), charge, won: `${won.length}/${out.length}`,
      mineHits: out.reduce((s, o) => s + (o.run.minesHit || 0), 0), hits: out.reduce((s, o) => s + o.run.hits, 0),
      boostsUsed: out.reduce((s, o) => s + (o.run.boostsUsed || 0), 0), meanWinTime: +mean(won.map(o => o.run.time)).toFixed(1),
      meanScore: Math.round(mean(out.map(o => o.result.total)))});
  }
  console.table(rows);
}
