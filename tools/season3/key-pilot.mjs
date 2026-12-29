// A keyboard pilot for end-to-end checks (tests only; never shipped in dist). It presses keys like a player: arrows are on or off.
// Every half second it sails copies of the voyage ahead with several steering styles and keeps the one that ends best.
import {minePilot} from '../../season3-simulate.mjs';
import * as S3 from '../../dist/season3-logic.js';

const STYLES = [{}, {margin: 6}, {margin: 16}, {lookAhead: 70}, {lookAhead: 28}, {collect: false}, {collect: false, margin: 6}, {collect: false, lookAhead: 70}, {avoid: false}, {lane: 'bank'}, {lane: 'bank', collect: false}, {throttle: .1, collect: false}];

/** Keys for this moment: arrows as -1/0/1, plus one-shot W (intercept) and Space (boost). */
export function keysFor(run, style = {}, memory = {}) {
  const c = minePilot(run, style), slow = c.throttle < .5, boostAt = run.missiles.find(m => !m.resolved && m.id !== memory.warned);
  const boost = !!boostAt && run.boostCharges > 0; if (boost) memory.warned = boostAt.id;
  return {throttle: slow ? (run.speed > 5 ? -1 : run.speed < 3 ? 1 : 0) : 1, steer: c.steer < -.2 ? -1 : c.steer > .2 ? 1 : 0,
    intercept: run.z < -1200 && S3.selectInterceptTarget(run) != null && run.interceptsLeft > 0, boost};
}
function apply(run, k) { if (k.intercept) S3.fireIntercept(run); if (k.boost) S3.activateBoost(run); }
/** Sails a copy to the end with one style, reacting every `every` frames. */
export function sailCopy(run, style, memory = {}, {every = 4, limit = 200} = {}) {
  const copy = structuredClone(run), seen = {...memory}; let k, f = 0; const until = copy.time + limit;
  while (['playing', 'docking'].includes(copy.state) && copy.time < until) { if (f++ % every === 0) { k = keysFor(copy, style, seen); apply(copy, k); } S3.stepRun(copy, k, 1 / 60); }
  return (copy.state === 'won' ? 1e6 + copy.health * 2000 + copy.supportCollected * 900 + (copy.boostsUsed > 0 ? 900 : 0) + (copy.intercepted.length ? 900 : 0) : 0) - copy.time - copy.z * .5;
}
export function planner() {
  const memory = {}; let style = {}, next = -1;
  const good = run => 1e6 + run.health * 2000 + 2700; // wins without losing another life, with a pickup, a boost and an interception
  return run => { if (run.time >= next) { next = run.time + .5; let best = sailCopy(run, style, memory);
    for (const s of STYLES) { if (best >= good(run)) break; const v = sailCopy(run, s, memory); if (v > best + 1) { best = v; style = s; } } } return keysFor(run, style, memory); };
}
/** The run as the page sends it: Infinity and Sets survive the trip. */
export const PACK = `(k,v)=>v===Infinity?'__inf':v instanceof Set?{__set:[...v]}:v`;
export const unpack = text => JSON.parse(text, (k, v) => v === '__inf' ? Infinity : v?.__set ? new Set(v.__set) : v);

if (process.argv[1]?.endsWith('key-pilot.mjs')) {
  let won = 0, n = 0, used = 0;
  const from = +(process.argv[2] || 1), to = +(process.argv[3] || from + 2);
  for (let seed = from; seed <= to; seed++) { const run = S3.createRun({supportSeed: seed * 7919, season3: {mines: true, storedBoost: true, startBoostCharges: 0}}), plan = planner(); let k, f = 0;
    while (['playing', 'docking'].includes(run.state) && run.time < 240) { if (f++ % 3 === 0) { k = plan(run); apply(run, k); } S3.stepRun(run, k, 1 / 60); }
    n++; won += run.state === 'won'; used += run.boostsUsed > 0 && run.supportCollected > 0 && run.intercepted.length > 0; }
  console.log(`keyboard pilot: ${won} of ${n} voyages won, ${used} with a pickup, a boost and an interception`);
}
