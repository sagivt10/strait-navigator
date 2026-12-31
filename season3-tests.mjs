// Season 3 prototype: Season 2 stays frozen, mines and the stored boost behave as agreed.
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import * as S2 from './dist/logic.js';
import * as S3 from './dist/season3-logic.js';
import {replayRun, ReplayRecorder} from './dist/replay.js';
import {scoreRun} from './dist/scoring.js';
import {pilot} from './harder-route-simulate.mjs';
import {voyage, minePilot, rowGaps} from './season3-simulate.mjs';
const pass = name => console.log(`PASS: ${name}`);
const sha = async file => createHash('sha256').update(await readFile(file)).digest('hex');

// 1. Season 2 rules, scoring, replay and backend are byte-identical to the bf87418 baseline (api.js: see M7 note).
const FROZEN = {
  'dist/logic.js': 'e8c41f7a069c518b0f7b893d71ba6fe678cc240b742c8d018779c861bf9b3a58',
  'dist/scoring.js': 'ed10abc6a509ad84202567f30d0be2e774ec4a5a3c4d518f68a870d1be325954',
  'dist/replay.js': '3d8c29e7009d7f7c9c8de2577002abad06195fce7f98a4a7e5363109dab62204',
  'dist/leaderboard-client.js': '3b179dccbcb25b68695cb9fac287d2bb45a0a0b5327a4867a0c58bfdf614aebc',
  'dist/replay-outbox.js': '259c1ace8cc88e5d2abc096710d44dd7c55dcff4890a0d1d0398a3ababdd5f75',
  // M7 (authorized): api.js routes each ticket to its own season's rules. Its Season 2 path is still proven by the
  // unchanged Season 2 server tests (pinned below) and by season3-backend-tests.mjs with Season 3 off.
  // M8 mine update: accept v22-replay-1 only on previously issued tickets. New tickets use v22-replay-2.
  'server/api.js': 'c0b59dca29d0ede9d29671f33b87ebcb777b3b7beb2cb343836a175db93f2f41',
  'server/api.test.js': 'f4f53346762c265064d6b210d137d0a82a6e686c26cebe8acad72f18bf546541',
  'server/store.js': 'de74fd6563d5be54674e24d5582951a88183a0e9a635200fdfc923c6ad53d88d',
  // Season 3 release (approved 2026-12-27): the deployed function defaults SN_SEASON3 to active. See release-function-tests.mjs.
  // Optional post-ticket browser count. Preview isolation and privacy tested in browser-count-tests.mjs.
  'netlify/functions/leaderboard.mjs': '5fdca569ed3ae57517bf177832aa683d39bd75e97514d2d0595d81476553d1e8',
  'supabase/migrations/202611050001_leaderboard.sql': '68d354faa6b7624732d40b5301d26d8ac2013b8c3849b0d191347189f61528ef',
  'supabase/migrations/202611050002_legacy_archive.sql': '4d6b8d26daa6ddc235956364cd096e0b324a5d2fb13e7b7d327446162eb1e640',
};
for (const [file, hash] of Object.entries(FROZEN)) assert.equal(await sha(file), hash, `Season 2 file changed: ${file}`);
pass(`${Object.keys(FROZEN).length} Season 2 rule, replay, backend and test files pinned (byte-identical to bf87418 except the M7 season and M8 mine replay routing in api.js and the release default in the Netlify function)`);

// 2. With both features off, the Season 3 module is Season 2, voyage by voyage, and its
//    recordings verify on Season 2's own replay.
{
  let n = 0;
  for (const fps of [20, 30, 60, 120, 144, 240]) for (const seed of [0, 1, 5, 8, 42, 1234567, 4294967295]) for (const style of [{}, {throttle: .8}, {avoid: false}]) {
    const a = S2.createRun({supportSeed: seed}), b = S3.createRun({supportSeed: seed}), rec = new ReplayRecorder(), dt = 1 / fps;
    while (['playing', 'docking'].includes(a.state) && a.time < 320) {
      if (a.z < -1470 && [5, 6].includes(S2.selectInterceptTarget(a))) { assert.equal(S2.fireIntercept(a), S3.fireIntercept(b)); rec.intercept(); }
      const c = pilot(a, style); rec.frame(c, dt); S2.stepRun(a, c, dt); S3.stepRun(b, c, dt);
    }
    const {season3, mines, minesHit, minesTriggered, lastMineContact, mineFieldCleared, boostCharges, boostsUsed, boostChargesCollected, lastBoostActivation, ...same} = b;
    assert.deepEqual(same, a, `seed ${seed} at ${fps} fps diverged`);
    const verified = replayRun(seed, JSON.parse(JSON.stringify(rec.snapshot())));
    assert.deepEqual(verified.run, a); n++;
  }
  pass(`${n} voyages: Season 3 with mines and stored boost off equals Season 2 and verifies on the Season 2 replay`);
}

// 3. Mines: contact geometry, once-only detonation, invulnerability, ordering.
const at = (season3, x, z, heading = 0, speed = 15) => Object.assign(S3.createRun({supportSeed: 7, season3}), {x, z, heading, speed});
const mineRun = (x, z, h, s) => { const r = at({mines: true}, x, z, h, s); r.mines = [{id: 1, x: 0, z: -100, radius: S3.MINE_RADIUS, detonated: false}]; return r; };
{
  const ahead = mineRun(0, -100 + S3.SHIP_HALF_LENGTH + S3.MINE_CONTACT - .3); S3.stepRun(ahead, {throttle: 0, steer: 0}, 1e-3);
  assert.equal(ahead.minesHit, 1); assert.equal(ahead.health, S2.MAX_HEALTH - 1); assert.equal(ahead.hits, 1); assert.equal(ahead.lastHit, 'mine');
  for (const side of [-1, 1]) {
    const graze = mineRun(side * (S3.MINE_CONTACT - .05), -100); S3.stepRun(graze, {throttle: 0, steer: 0}, 1e-3); assert.equal(graze.minesHit, 1, 'tangent edge hits');
    const clear = mineRun(side * (S3.MINE_CONTACT + .05), -100); S3.stepRun(clear, {throttle: 0, steer: 0}, 1e-3); assert.equal(clear.minesHit, 0, 'just outside misses');
  }
  const centre = mineRun(0, -100); S3.stepRun(centre, {throttle: 0, steer: 0}, 1e-3); assert.equal(centre.minesHit, 1);
  // Lingering on the spot: the detonated mine is gone, so no second hit after the invulnerability.
  for (let i = 0; i < 200; i++) S3.stepRun(centre, {throttle: 0, steer: 0}, .05);
  assert.equal(centre.minesHit, 1); assert.equal(centre.minesTriggered, 1); assert.equal(centre.health, S2.MAX_HEALTH - 1);
  // An earlier hit does not protect against a fresh mine. The normal cooldown restarts.
  const shielded = mineRun(0, -100); shielded.invulnerable = 2; S3.stepRun(shielded, {throttle: 0, steer: 0}, 1e-3);
  assert.equal(shielded.minesTriggered, 1); assert.equal(shielded.minesHit, 1); assert.equal(shielded.health, S2.MAX_HEALTH - 1); assert.equal(shielded.invulnerable, 3.5); assert.equal(shielded.mines[0].detonated, true);
  // Two distinct mines on successive frames can sink the ship even within 3.5s.
  for (const fps of [20, 30, 60, 120]) {
    const r = mineRun(0, -100);
    S3.stepRun(r, {}, 1 / fps);
    r.mines.push({...r.mines[0], id: 2, z: -120, detonated: false});
    r.z = -120;
    S3.stepRun(r, {}, 1 / fps);
    assert.deepEqual([r.state, r.health, r.hits, r.minesHit, r.lastHit], ['lost', 0, 2, 2, 'mine']);
    assert.equal(r.lastMineContact.id, 2);
  }
  // A missile hit and a mine in the same step cost one hull point: the mine finds the hull invulnerable.
  const both = mineRun(0, -100); both.missiles = [{id: 1, zoneIndex: 0, start: 0, impactAt: .001, x: 0, z: -100, radius: 10, resolved: false, fromX: 0, fromZ: 0}];
  S3.stepRun(both, {throttle: 0, steer: 0}, .01); assert.equal(both.hits, 1); assert.equal(both.lastHit, 'missile'); assert.equal(both.minesTriggered, 1); assert.equal(both.minesHit, 0);
  // Second hull point lost to a mine ends the voyage.
  const last = mineRun(0, -100); last.health = 1; S3.stepRun(last, {throttle: 0, steer: 0}, 1e-3); assert.equal(last.state, 'lost');
  // One step at boosted top speed (28 m/s at 20 fps moves 1.4 m) cannot pass through a mine.
  const fast = mineRun(0, -100 + S3.SHIP_HALF_LENGTH + S3.MINE_CONTACT + 1.3, 0, 28); fast.boostUntil = 99;
  for (let i = 0; i < 3; i++) S3.stepRun(fast, {throttle: 1, steer: 0}, .05);
  assert.equal(fast.minesHit, 1, 'no tunnelling at boosted speed');
  pass('mines: centre, both tangent edges, just outside, boosted step, invulnerability, lingering, mine plus missile, final hull point');
}

// 4. Mine layout: every row leaves lanes wide enough for the hull, and crates never land among mines.
{
  for (const field of S3.MINE_FIELDS) for (const row of field.rows) {
    const gaps = rowGaps(row, 0); assert(gaps.length >= 3, 'at least three lanes per row');
    for (const g of gaps) assert(g.hi - g.lo >= 8, `lane at z ${row.z} is ${(g.hi - g.lo).toFixed(1)} m wide`);
  }
  let moved = 0;
  for (let x = -40; x <= 40; x += 4) for (let z = -380; z >= -470; z -= 5) {
    const r = at({mines: true}, x, z); r.supportCharges = 1; r.distance = -z; S3.stepRun(r, {throttle: 0, steer: 0}, 1e-3);
    const d = r.supportPending; if (!d) continue;
    for (const m of r.mines) assert(Math.hypot(m.x - d.x, m.z - d.z) >= S3.MINE_CRATE_CLEARANCE, `crate at ${d.x.toFixed(1)},${d.z.toFixed(1)} sits among mines`);
    if (Math.abs(d.z - (r.z - S2.SUPPORT_DROP_DISTANCE)) > 1) moved++;
  }
  assert(moved > 0, 'some drops are moved past the field');
  pass(`layout: every lane at least 8 m wide; ${moved} crate drops carried past the field, none among mines`);
}

// 5. A clean route through the field exists for every seed, frame rate, lane and speed.
{
  let n = 0;
  for (const seed of Array.from({length: 20}, (_, i) => (i * 2654435761) >>> 0)) for (const fps of [20, 60]) for (const lane of [undefined, 'slalom', 'bank']) for (const boost of ['none', 'field']) {
    const {run} = voyage({variant: boost === 'none' ? 'B' : 'D', seed, fps, style: {lane}, boost, startBoostCharges: boost === 'none' ? 0 : 1, limit: 60});
    assert.equal(run.minesHit, 0, `seed ${seed} ${fps} fps lane ${lane} boost ${boost} hit a mine`); n++;
  }
  pass(`${n} field passes (20 seeds x 20/60 fps x 3 lanes x cruise/boost) with no mine contact`);
}

// 6. Stored boost: charges, refusals, timing, crates, restart.
{
  const off = at({storedBoost: false}, 0, -10); off.boostCharges = 1; assert.equal(S3.activateBoost(off), false, 'off in variants A and B');
  const empty = at({storedBoost: true}, 0, -10); assert.equal(S3.boostBlockReason(empty), 'empty'); assert.equal(S3.activateBoost(empty), false);
  const one = at({storedBoost: true, startBoostCharges: 1}, 0, -10); assert.equal(one.boostCharges, 1);
  assert.equal(S3.activateBoost(one), true); assert.equal(one.boostCharges, 0); assert.equal(one.boostUntil, one.time + S2.BOOST_DURATION);
  const two = at({storedBoost: true, startBoostCharges: 2}, 0, -10); S3.activateBoost(two); assert.equal(S3.boostBlockReason(two), 'active'); assert.equal(S3.activateBoost(two), false, 'no stacking');
  const back = at({storedBoost: true, startBoostCharges: 1}, 0, -10, 0, -2); assert.equal(S3.boostBlockReason(back), 'reverse');
  // Boost reaches 28 m/s and ends after 8 s of run time; pause is just no steps, so it cannot drain.
  const t = at({storedBoost: true, startBoostCharges: 1}, 0, 0, 0, 15.2); S3.activateBoost(t);
  for (let i = 0; i < 100; i++) S3.stepRun(t, {throttle: 1, steer: 0}, .05);
  assert(t.speed > 25, `boosted speed ${t.speed}`);
  for (let i = 0; i < 80; i++) S3.stepRun(t, {throttle: 1, steer: 0}, .05);
  assert(t.boostUntil <= t.time); assert.equal(S3.boostBlockReason(t), 'empty');
  // A boost crate stores a charge instead of firing; full storage leaves the crate in the water.
  const crate = kind => Object.assign(at({storedBoost: true}, 0, -100), {supportDrop: {id: 1, kind, x: 0, z: -100, spawnedAt: 0, expiresAt: 99, radius: S2.SUPPORT_PICKUP_RADIUS}});
  const c1 = crate('boost'); S3.stepRun(c1, {throttle: 0, steer: 0}, .01); assert.equal(c1.boostCharges, 1); assert.equal(c1.boostUntil, 0); assert.equal(c1.supportCollected, 1);
  const full = crate('boost'); full.boostCharges = S3.MAX_BOOST_CHARGES; S3.stepRun(full, {throttle: 0, steer: 0}, .01); assert.equal(full.supportCollected, 0); assert(full.supportDrop);
  const auto = Object.assign(at({}, 0, -100), {supportDrop: {id: 1, kind: 'boost', x: 0, z: -100, spawnedAt: 0, expiresAt: 99, radius: 8}});
  S3.stepRun(auto, {throttle: 0, steer: 0}, .01); assert(auto.boostUntil > auto.time, 'variant B keeps the Season 2 automatic boost');
  assert.equal(S3.createRun({season3: {storedBoost: true, startBoostCharges: 1}}).boostCharges, 1, 'restart restores the test charge');
  assert.equal(S3.createRun({season3: {storedBoost: true, startBoostCharges: 9}}).boostCharges, S3.MAX_BOOST_CHARGES);
  pass('stored boost: off in A/B, empty and reverse refusals, no stacking, 8 s at 28 m/s, crate stores a charge, full storage keeps the crate, restart');
}

// 7. Prototype replay: a recorded D voyage with taps reproduces exactly.
{
  for (const seed of [0, 42, 4294967295]) for (const fps of [20, 60, 144]) {
    const events = [], {run} = voyage({variant: 'D', seed, fps, boost: 'missile', startBoostCharges: 1, events});
    assert(events.some(e => e[0] === 'b'), 'voyage used a boost');
    const again = S3.replaySeason3(seed, run.season3, JSON.parse(JSON.stringify(events)));
    assert.deepEqual(again, run);
  }
  assert.throws(() => S3.replaySeason3(0, {storedBoost: true}, [['b']]), /Impossible boost/);
  pass('prototype replay with boost and intercept events reproduces 9 voyages exactly; an impossible boost is refused');
}

// 8. Season 2 scoring on Season 3 runs: a mine hit is a hit.
{
  const won = {...S3.createRun({season3: {mines: true}}), state: 'won', time: 150, distance: 1800};
  const mined = {...won, health: 1, hits: 1, minesHit: 1};
  const missiled = {...won, health: 1, hits: 1};
  assert.equal(scoreRun(mined).total, scoreRun(missiled).total);
  assert.equal(scoreRun(won).total - scoreRun(mined).total, 700);
  pass('Season 2 scoring: a mine hit costs the same 700 points as any other hit');
}

// 9. The experiment switch exists only on a local host; anywhere else the game is the M5 candidate.
{
  const {season3Variant} = await import('./dist/season3-prototype.js');
  const place = (hostname, search) => ({hostname, search});
  for (const host of ['strait-navigator.netlify.app', 'deploy-preview-6--strait-navigator.netlify.app', '192.168.1.20', 'example.com'])
    assert.equal(season3Variant(place(host, '?s3=D&charge=1')), null, host);
  assert.equal(season3Variant(place('localhost', '')), null); assert.equal(season3Variant(place('localhost', '?s3=Z')), null);
  assert.deepEqual(season3Variant(place('localhost', '?s3=d&charge=1')).config, {mines: true, storedBoost: true, startBoostCharges: 1});
  assert.equal(season3Variant(place('127.0.0.1', '?s3=B&charge=1')).charge, 0, 'no charge without stored boost');
  assert.deepEqual(season3Variant(place('localhost', '?s3=A')).config, {mines: false, storedBoost: false, startBoostCharges: 0});
  const game = await readFile('dist/game.js', 'utf8');
  assert(game.includes('const season3Review=season3Variant(globalThis.location),season3=season3Review||SEASON3_RELEASE;'), 'without the switch the game runs the release rules');
  assert(game.includes('const begin=review?null:leaderboardClient.begin();'), 'prototype voyages never ask for a ranked ticket');
  const {SEASON3_RELEASE} = await import('./dist/season3-prototype.js');
  assert.deepEqual(SEASON3_RELEASE.config, {mines: true, storedBoost: true, startBoostCharges: 0}, 'the release is variant D with no starting boost');
  assert.equal(SEASON3_RELEASE.variant, 'D'); assert(Object.isFrozen(SEASON3_RELEASE) && Object.isFrozen(SEASON3_RELEASE.config));
  pass('variant switch: off on every non-local host and without ?s3=; A-D parsed; prototype never requests a ranked ticket; release = D, zero boost');
}
