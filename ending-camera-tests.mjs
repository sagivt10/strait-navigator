// The close framing of both endings and the entry picture: timing, composition, never under water, and presentation only.
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import * as THREE from './dist/vendor/three.module.js';
import {CLOSE, closeWeight, defeatFraming, victoryFraming, entryFraming, placeClose} from './dist/ending-camera.js';
import {DEFEAT} from './dist/defeat-cinematic.js';

// 1. The impact keeps the gameplay camera; close before the line; all of the line is close; the wide empty water is back before the results.
assert.equal(closeWeight(0), 0); assert.equal(closeWeight(DEFEAT.impact), 0, 'the impact is untouched');
for (let t = DEFEAT.quote; t <= DEFEAT.quote + DEFEAT.quoteLength; t += .05) assert.equal(closeWeight(t), 1, `close through the line (t ${t.toFixed(2)})`);
assert.ok(CLOSE.near <= DEFEAT.quote && CLOSE.hold >= DEFEAT.quote + DEFEAT.quoteLength); assert.ok(closeWeight(DEFEAT.results) < .02 && closeWeight(9) === 0, 'back to the approved wide view');
let last = 0; for (let t = 0; t < CLOSE.near; t += 1 / 60) { const w = closeWeight(t); assert.ok(w >= last && w - last < .04, 'eases in, no jump'); last = w; }
console.log('PASS: ending camera: impact untouched, close for the whole line, wide again for the empty water');

// 2. Composition: his whole figure is in the picture, large, and where asked, for every screen shape, side and heading.
const TALL = 2.24, camera = new THREE.PerspectiveCamera(56, 1, .2, 2200), position = new THREE.Vector3(), look = new THREE.Vector3();
function view(framing, aspect, {heading = 0, side = 1, y = 1.2, water = 0, waterAt = null} = {}) {
  const feet = new THREE.Vector3(5, y, -700), head = new THREE.Vector3(5, y + TALL * .9, -700);
  camera.fov = placeClose(framing, {head, feet, heading, side, tall: TALL, aspect, water, waterAt}, position, look); camera.aspect = aspect; camera.updateProjectionMatrix(); camera.position.copy(position); camera.lookAt(look); camera.updateMatrixWorld(true);
  const top = new THREE.Vector3(5, y + TALL, -700).project(camera), foot = feet.clone().project(camera);
  return {top, foot, size: (top.y - foot.y) / 2, distance: position.distanceTo(head)};
}
for (const [w, h] of [[390, 844], [320, 568], [768, 1024], [844, 390], [1280, 720], [1440, 900], [2560, 1080]]) for (const heading of [0, .7, -1.2]) {
  const aspect = w / h;
  for (const side of [1, -1]) { const v = view(defeatFraming(aspect), aspect, {heading, side}); assert.ok(v.size > .33 && v.size < .6 && v.top.y < .8 && v.foot.y > -.95 && Math.abs(v.top.x) < .25, `defeat ${w}x${h}: ${JSON.stringify(v)}`); }
  const v = view(victoryFraming(aspect, w), aspect, {heading}); assert.ok(v.size > .33 && v.size < .62 && v.top.y < .92, `victory ${w}x${h}: ${JSON.stringify(v)}`);
  if (aspect < 1) assert.ok(v.foot.y > -.35, 'dances above the score card'); else assert.ok(v.top.x + .16 / aspect * 1.4 < 1 - 2 * Math.min(380, .46 * w) / w + .1, `dances beside the score card (${w}x${h}: ${v.top.x})`);
  const e = view(entryFraming(aspect), aspect, {heading}); assert.ok(e.top.y < .75 && Math.abs(e.top.x) < .5, 'entry: in the free part of the screen');
}
// Going under: the eye stops at the waterline, and a swell never covers the lens.
for (const y of [1, 0, -1, -2, -4]) { view(defeatFraming(.46), .46, {y, waterAt: () => .9}); assert.ok(position.y >= .9 + .5 * TALL && look.y > -.6, `y ${y}: lens ${position.y}, look ${look.y}`); }
console.log('PASS: ending camera: he fills a third to a half of the picture at every size, clear of the score card, lens above the waves');

// 3. Presentation only.
const module = await readFile('dist/ending-camera.js', 'utf8'), game = await readFile('dist/game.js', 'utf8');
const bare = module.replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, ''); assert.ok(!/\brun\b/.test(bare) && !/^import /m.test(bare), 'no run, no imports');
const code = game.slice(game.indexOf('function frameEntry'), game.indexOf('const defeatLook=')); assert.ok(!/run\.(?!heading)/.test(code), 'reads the heading only'); assert.ok(!/run\.\w+\s*[-+*]?=[^=]/.test(code), 'writes nothing to the run');
assert.ok(game.includes('function reset(challenge=null){if(!visualsReady)return;endLens=0;'), 'a new voyage starts with the player\'s own lens');
console.log('PASS: ending camera reads the captain on screen and the heading, and changes nothing in the voyage');
