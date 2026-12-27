// Thumb Arc HUD prototype: local-only switch, presentation only, reference geometry, readable contrast.
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import * as S3 from './dist/season3-logic.js';
import {hudChoice, arcView, formatRemaining, knots, mineWarning, interceptLabel, boostLabel, ARC_LAYOUT} from './dist/hud-arc.js';
import {minePilot} from './season3-simulate.mjs';
const pass = name => console.log(`PASS: ${name}`);
const place = (hostname, search) => ({hostname, search});

// 1. The HUD switch exists only on a local host, and only with ?hud=.
{
  for (const host of ['strait-navigator.netlify.app', 'example.com', '192.168.1.20', 'localhost.evil.com'])
    for (const q of ['?hud=arc', '?hud=classic', '?hud=arc&slots=1']) assert.equal(hudChoice(place(host, q)), null, `${host}${q}`);
  for (const host of ['strait-navigator.netlify.app', '192.168.1.20']) for (const coarse of [true, false])
    assert.equal(hudChoice(place(host, '?s3=D'), {coarse}), null, `${host} ?s3=D`);
  for (const host of ['localhost', '127.0.0.1', '[::1]']) for (const coarse of [true, false]) {
    assert.equal(hudChoice(place(host, ''), {coarse}), null);
    assert.equal(hudChoice(place(host, '?hud=other'), {coarse}), null);
    assert.deepEqual(hudChoice(place(host, '?hud=arc'), {coarse}), {hud: 'arc', slots: false, implicit: false});
    assert.deepEqual(hudChoice(place(host, '?hud=ARC&slots=1'), {coarse}), {hud: 'arc', slots: true, implicit: false});
    assert.deepEqual(hudChoice(place(host, '?hud=classic&slots=1'), {coarse}), {hud: 'classic', slots: false, implicit: false});
    // Unified HUD: a Season 3 review voyage without ?hud= gets Thumb Arc on touch and with a mouse alike.
    assert.deepEqual(hudChoice(place(host, '?s3=D'), {coarse}), {hud: 'arc', slots: false, implicit: true});
    assert.deepEqual(hudChoice(place(host, '?s3=D&hud=classic'), {coarse}), {hud: 'classic', slots: false, implicit: false});
  }
  for (const host of ['strait-navigator.netlify.app', 'localhost']) for (const coarse of [true, false])
    assert.deepEqual(hudChoice(place(host, ''), {coarse, release: true}), {hud: 'arc', slots: false, implicit: true, release: true}, 'the release HUD is Thumb Arc on every device');
  pass('HUD switch: off on every non-local host; Thumb Arc is the release and review default on touch and desktop; Classic kept as a local option');
}

// 2. Presentation only: the HUD never writes to the run, and the game builds and steps runs the same way for either HUD.
{
  const freeze = o => { for (const v of Object.values(o)) if (v && typeof v === 'object') freeze(v); return Object.freeze(o); };
  let checked = 0;
  for (const seed of [0, 7, 42]) for (const charge of [0, 1]) {
    const run = S3.createRun({supportSeed: seed, season3: {mines: true, storedBoost: true, startBoostCharges: charge}}), dt = 1 / 60;
    while (['playing', 'docking'].includes(run.state) && run.time < 200) {
      const c = minePilot(run, {lane: 'slalom'}); if (run.time > 3 && run.boostCharges && run.boostUntil <= run.time) S3.activateBoost(run);
      S3.stepRun(run, c, dt);
      if (Math.round(run.time / dt) % 30) continue;
      const before = JSON.stringify(run), target = S3.selectInterceptTarget(run);
      for (const state of ['playing', 'paused', 'docking']) arcView(freeze(structuredClone(run)), {state, target, storedBoost: true});
      arcView(run, {state: 'playing', target, storedBoost: true});
      assert.equal(JSON.stringify(run), before); checked++;
    }
  }
  const hud = await readFile('dist/hud-arc.js', 'utf8'), game = await readFile('dist/game.js', 'utf8');
  assert(!/\brun\s*\.\s*[A-Za-z_$][\w$]*\s*(?:=(?!=)|\+=|-=|\+\+|--)|\brun\s*\[/.test(hud), 'hud-arc.js never assigns to the run');
  assert(hud.includes("if (e.key !== 'Escape' || e.repeat || e.defaultPrevented) return;"), 'the Escape that skips the opening film does not also pause the voyage');
  assert(!/stepRun|createRun|fireIntercept|activateBoost/.test(hud), 'hud-arc.js never steps the simulation or fires equipment itself');
  assert(game.includes("const createRun=options=>season3?Season3.createRun({...options,season3:season3.config}):createSeason2Run(options);"), 'createRun does not depend on the HUD');
  assert(game.includes('const stepRun=season3?Season3.stepRun:stepSeason2Run;'), 'stepRun does not depend on the HUD');
  assert.equal((game.match(/hudProto/g) || []).length, 9, 'the HUD choice is read in exactly the reviewed places (M7: review-only gates moved to `review`; the HUD itself, Try again, the end layer, the defeat cinematic and the victory view stay on hudProto)');
  pass(`presentation only: ${checked} live run states unchanged by the HUD view (frozen copies too); rules independent of the HUD`);
}

// 3. Review voyages (?hud= or ?s3= on a local host) are practice only; the M7 release HUD is ranked.
{
  const game = await readFile('dist/game.js', 'utf8');
  assert(game.includes('const hudReview=hudChoice(globalThis.location),hudProto=hudReview||hudChoice(globalThis.location,{release:true}),review=!!(season3Review||hudReview);'), 'review = an explicit local switch; the release HUD is not a review');
  assert(game.includes('const begin=review?null:leaderboardClient.begin();'), 'review voyages never ask for a ranked ticket');
  assert(game.includes('if(!review)leaderboardClient.board()'), 'review voyages do not fetch the board');
  assert(game.includes("if(review||isLocal(globalThis.location)&&new URLSearchParams(location.search).get('debug')==='1')Object.defineProperty(globalThis,'__snDebug'"), 'the read-only debug view exists only in a review voyage or with ?debug=1 on a local host');
  assert(game.includes("const demo=review&&new URLSearchParams(location.search).get('defeat');"), 'the defeat shortcut exists only in review voyages');
  assert(game.includes('if(review)installHudSelector(document,hudProto);'), 'the HUD switch exists only in review voyages');
  assert(!/captureMaster|capture=master|get\('capture'\)/.test(game), 'no marketing capture override in the release game');
  // M6: review-only gating. Season 2 wording and the public speech layout are untouched.
  assert(game.includes("kind==='boost'?(season3?.config.storedBoost?'Boost +1':'Speed ×2')"), 'Season 2 keeps "Speed ×2"; Season 3 says "Boost +1"');
  assert(game.includes("$('supply-label').textContent=season3?.config.storedBoost?'Boost active':'Speed ×2';"), 'Season 2 active-boost wording kept');
  assert(game.includes('const view=celebrationResults&&!hudProto?victoryViewport('), 'only review voyages skip the split speech view');
  assert(game.includes('reviewEnd=installReviewEnd({document,choice:hudProto,actions:{skip:skipFinale}});'), 'Skip exists only through the review layer');
  pass('review voyages: practice only, no ranked ticket, no board fetch, HUD switch and defeat shortcut; debug view only for reviews or ?debug=1 locally; no capture override');
}

// 4. What the HUD shows.
{
  assert.equal(formatRemaining(1760.4), '1.76 km'); assert.equal(formatRemaining(1000), '1.00 km'); assert.equal(formatRemaining(999.4), '999 m');
  assert.equal(formatRemaining(-5), '0 m'); assert.equal(knots(15.2), 30); assert.equal(knots(-3), 6); assert.equal(knots(NaN), 0);
  const base = {z: -40, time: 10, boostUntil: 0, boostCharges: 0, health: 2, speed: 10, interceptsLeft: 1, state: 'playing'};
  let v = arcView(base, {target: 3, storedBoost: true});
  assert.equal(v.distanceText, '1.76 km'); assert.equal(v.intercept.state, 'ready'); assert.equal(v.boost.state, 'empty'); assert.equal(v.hull.fraction, 1);
  assert.equal(arcView(base, {target: -1}).intercept.state, 'unavailable');
  assert.equal(arcView(base, {target: 3, state: 'paused'}).intercept.state, 'unavailable');
  assert.equal(arcView({...base, interceptsLeft: 0}, {target: 3}).intercept.state, 'empty');
  assert.equal(arcView(base, {storedBoost: false}).boost.state, 'hidden');
  assert.equal(arcView({...base, boostCharges: 1}, {storedBoost: true}).boost.state, 'ready');
  v = arcView({...base, boostUntil: 14, boostCharges: 1}, {storedBoost: true});
  assert.equal(v.boost.state, 'active'); assert.equal(v.boost.fraction, .5); assert.equal(v.boost.seconds, 4);
  assert.equal(arcView({...base, health: 1}).hull.fraction, .5);
  assert.equal(mineWarning({...base, mines: []}), '');
  assert.equal(mineWarning({...base, z: S3.MINE_FIELD_SPAN.near + 60, mines: []}), 'Mines ahead · 60 m');
  assert.equal(mineWarning({...base, z: (S3.MINE_FIELD_SPAN.near + S3.MINE_FIELD_SPAN.far) / 2, mines: []}), 'In the minefield');
  for (const state of ['ready', 'unavailable', 'empty']) assert(interceptLabel({state, count: 1, target: 2}).length > 10);
  for (const state of ['ready', 'active', 'empty', 'unavailable']) assert(boostLabel({state, count: 1, seconds: 3}).length > 10);
  pass('status bar, equipment states, boost timer and accessible labels follow the run');
}

// 5. Reference geometry (Option B at 390 x 844) and touch targets.
{
  const W = 390, H = 844, L = ARC_LAYOUT;
  const at = {intercept: [L.intercept.x, H - L.intercept.y], boost: [L.boost.x, H - L.boost.y], shield: [L.shield.x, H - L.shield.y], repair: [L.repair.x, H - L.repair.y], joystick: [W - L.joystick.x, H - L.joystick.y]};
  assert.deepEqual(at, {intercept: [53, 771], boost: [50, 698], shield: [108, 719], repair: [127, 775], joystick: [314, 749]});
  assert.deepEqual([L.intercept.d, L.boost.d, L.shield.d, L.repair.d, L.joystick.d, L.joystick.thumb], [58, 46, 40, 40, 120, 42]);
  assert.deepEqual([L.bar.margin, L.bar.width, L.bar.height, L.bar.radius], [15, 360, 44, 22]);
  const keys = ['intercept', 'boost', 'shield', 'repair'], half = k => Math.max(L[k].d, L.minTarget) / 2;
  for (let i = 0; i < keys.length; i++) for (let j = i + 1; j < keys.length; j++) {
    const [a, b] = [keys[i], keys[j]], [ax, ay] = at[a], [bx, by] = at[b];
    assert(Math.abs(ax - bx) >= half(a) + half(b) || Math.abs(ay - by) >= half(a) + half(b), `${a} and ${b} hit squares overlap`);
  }
  assert(Math.max(...keys.map(k => at[k][0] + half(k))) < at.joystick[0] - L.joystick.d / 2, 'the arc stays clear of the joystick at 390 px');
  pass('Option B geometry at 390 x 844; 48 px minimum hit areas never overlap');
}

// 6. Readable contrast on the translucent navy, over the brightest sky and the darkest water.
{
  const hex = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
  const over = (fg, a, bg) => fg.map((c, i) => c * a + bg[i] * (1 - a));
  const lum = c => { const [r, g, b] = c.map(v => { v /= 255; return v <= .03928 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4; }); return .2126 * r + .7152 * g + .0722 * b; };
  const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + .05) / (y + .05); };
  const ink = hex('#061d2a'), white = hex('#f7feff'), cyan = hex('#61f4e2'), amber = hex('#ffd067'), sky = [255, 255, 255], deep = [0, 0, 0];
  const worst = [];
  for (const [name, fg, alpha] of [['bar text', white, .86], ['bar KN label', cyan, .86], ['subtitle', white, .80], ['danger line', white, .80]])
    for (const bg of [sky, deep]) worst.push([name, ratio(fg, over(ink, alpha, bg))]);
  worst.push(['badge on cyan', ratio(ink, cyan)], ['badge on amber', ratio(ink, amber)]);
  for (const [name, r] of worst) assert(r >= 4.5, `${name} contrast ${r.toFixed(2)} < 4.5`);
  pass(`contrast: every HUD text ≥ 4.5:1 on bright sky and dark water (lowest ${Math.min(...worst.map(w => w[1])).toFixed(1)}:1)`);
}
