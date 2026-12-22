import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import * as THREE from './dist/vendor/three.module.js';
import {COUNT_LENGTH, createIntroFilm, gentle, installIntroFilm, pose, storyboard} from './dist/intro-film.js';
import {COURSE_LENGTH, DRONES, MISSILE_ZONES, channelAt} from './dist/logic.js';
import {createLandform} from './dist/coastline.js';

const home = {position: [0, 7.3, 23.4], target: [0, 2.2, -22], fov: 56}, harbour = [channelAt(-COURSE_LENGTH).center, -COURSE_LENGTH], ship = [0, 8], args = {channelAt, courseLength: COURSE_LENGTH, harbour, ship, home};
const land = createLandform({channelAt, courseLength: COURSE_LENGTH, zones: MISSILE_ZONES});
for (const aspect of [1.78, .46]) {
  const board = storyboard({...args, aspect}); assert(board.length >= 12 && board.length <= 15, `${board.length} s`); assert.deepEqual(board.shots.map(s => s.name), ['captain', 'narrows', 'bend', 'harbour', 'helm']);
  // Every frame: finite, over water, off the cliffs, above the waves, and never a jump inside a shot.
  for (const s of board.shots) { let last = null, fastest = 0; for (let t = 0; t <= s.length + 1e-9; t += 1 / 60) { const p = pose(s, t); assert(p.every(Number.isFinite)); const [x, y, z, tx, ty, tz, fov] = p, ch = channelAt(z); assert(Math.abs(x - ch.center) < ch.halfWidth + 5, `${s.name} ${t.toFixed(2)}: ${x - ch.center} of ${ch.halfWidth}`); assert(y > (s.name === 'captain' ? 1.9 : 6), `${s.name} at ${y}`); assert(fov > 20 && fov < 80); assert(Math.hypot(tx - x, ty - y, tz - z) > 2); for (const side of [-1, 1]) { const v = (x - ch.center) * side - land.shoreline(side, z); if (v > 0) assert(land.height(side, z, v) < y, 'inside a cliff'); }
      if (last) fastest = Math.max(fastest, Math.hypot(x - last[0], y - last[1], z - last[2]) * 60); last = p; } assert(fastest < 190, `${s.name} moves at ${fastest}`); }
  const end = pose(board.shots.at(-1), 99); home.position.forEach((v, i) => assert(Math.abs(end[i] - v) < 1e-9)); assert.equal(end[6], home.fov, 'ends in the player\'s own view');
  assert(pose(board.shots[1], 1)[2] < DRONES[9].z + 40, 'flies at the first drone'); const still = gentle(board); assert(still.length < board.length); for (const s of still.shots) assert.deepEqual(pose(s, 0), pose(s, s.length), 'reduced motion holds still');
}

// A page with just enough in it.
function page() {
  const element = tag => { const set = new Set(), e = {tag, className: '', textContent: '', style: {}, children: [], handlers: {}, attributes: {}, parent: null, hidden: false, classList: {add: (...k) => k.forEach(x => set.add(x)), remove: (...k) => k.forEach(x => set.delete(x)), toggle: (k, on) => on ? set.add(k) : set.delete(k), contains: k => set.has(k)}, append(...c) { for (const x of c) { if (x?.tag) x.parent = e; e.children.push(x); } }, after(x) { e.next = x; }, remove() { e.parent = null; }, setAttribute(k, v) { e.attributes[k] = v; }, addEventListener(k, f) { e.handlers[k] = f; }}; return e; };
  return {createElement: element, head: element('head'), body: element('body')};
}
globalThis.requestAnimationFrame = f => f(); const focus = [], sounds = [], clock = [];
const make = (extra = {}) => { const document = page(), camera = new THREE.PerspectiveCamera(56, 1.78, .2, 2200), ocean = {mesh: new THREE.Object3D(), uniforms: {uAnchor: {value: new THREE.Vector2()}}}; return {document, camera, ocean, film: createIntroFilm(THREE, {assets: {lookFrom: v => focus.push(v)}, document, camera, ocean, channelAt, courseLength: COURSE_LENGTH, harbour, ship: () => ship, home: () => home, sound: (k, n) => sounds.push(n), onStage: v => clock.push(v), ...extra})}; };
{
  const {film, document, camera, ocean} = make(), ends = []; film.play({onEnd: s => ends.push(s)}); assert(film.active && document.body.classList.contains('filming')); let drawn = 0; film.prime(() => drawn++); assert.equal(drawn, 5, 'one frame of every cut is drawn in the dark');
  const root = document.body.children.at(-1), text = root.children.find(c => c.className === 'title').children.map(c => c.textContent); assert.deepEqual(text, ['STRAIT OF HORMUZ', '', '1,808 m to harbour'], 'the distance is the one the game measures');
  for (let i = 0; i < 60 * 9.5; i++) { film.update(1 / 60); film.placeSea(); } assert.equal(film.shot, 'harbour'); assert(Math.abs(ocean.mesh.position.z - harbour[1]) < 60, 'the sea is under the camera, not the ship'); assert(!film.counting);
  while (film.active) film.update(1 / 60); assert.deepEqual(ends, [false]); assert.deepEqual(sounds, [3, 2, 1]); assert(Math.abs(camera.position.y - home.position[1]) < 1e-9 && camera.fov === 56);
  assert(clock.every((v, i) => v <= 0 && (!i || v >= clock[i - 1])) && clock.at(-1) === 0, 'the stage clock runs up to zero, so waves and drones join the voyage'); assert.equal(focus.at(-1), null); assert(!document.body.classList.contains('filming')); film.update(1); assert.deepEqual(ends, [false], 'ends once');
}
for (const how of ['button', 'Escape', 'Enter', ' ']) { // skipping works from the first moment and calls the same start
  const {film, document} = make(), ends = []; assert.equal(film.key({key: 'Escape'}), false, 'keys are untouched outside the film'); film.play({onEnd: s => ends.push(s)}); if (how === 'button') document.body.children.at(-1).children.at(-1).handlers.click(); else { assert.equal(film.key({key: 'ArrowUp'}), false); assert.equal(film.key({key: how, repeat: true}), false); let stopped = 0; assert.equal(film.key({key: how, preventDefault: () => stopped++}), true); assert.equal(stopped, 1); } assert.deepEqual(ends, [true]); assert(!film.active);
}
{ const {film} = make(); let ended = 0; film.play({onEnd: () => ended++}); let frames = 0; while (film.active && frames < 999) { film.update(.11); frames++; } assert.equal(ended, 1); assert(frames < 60, `a machine at 9 frames a second goes to the helm early (${frames})`); }
{ const {film} = make({calm: () => true}); film.play({onEnd() {}}); assert.deepEqual(film.board.shots.map(s => s.name), ['captain', 'harbour', 'helm']); }
{ const document = page(), b = document.createElement('button'); make().film.addReplay(b, () => {}); assert(b.next.handlers.click); const c = document.createElement('button'); make({when: 'always'}).film.addReplay(c, () => {}); assert.equal(c.next, undefined); }
assert.equal(installIntroFilm(THREE, {assets: null}), null, 'never without the modelled scene'); assert(COUNT_LENGTH > 2);
// The film must stay outside the voyage: it starts before reset() and reset() is the only way out.
const game = await fs.readFile('dist/game.js', 'utf8'), source = await fs.readFile('dist/intro-film.js', 'utf8'); assert(!/logic\.js|stepRun|replay\.js|fetch\(|localStorage/.test(source));
const roll = game.slice(game.indexOf('function rollFilm('), game.indexOf('function animateLiveEntry(')); assert(roll.includes('launch(challenge)') && !/stepRun|ReplayRecorder|submit|reset\(challenge/.test(roll)); assert(game.includes("if(state==='playing'||state==='docking'){const controls=input();"), 'the simulation only runs while playing');
console.log('PASS: the introduction lasts 12 to 15 s, keeps clear of the cliffs, ends in the player\'s view, can be skipped at once by button or key, and always starts the voyage through the same reset.');
