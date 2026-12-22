import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import * as THREE from './dist/vendor/three.module.js';
import {SHAKE, createBlastSound, createImpactFeedback, createShake, installImpactFeedback, nearness, shakeChoice} from './dist/impact-feedback.js';
import {HazardEffects} from './dist/effects.js';
import {seaGLSL} from './dist/sea-state.js';
import {createRun, stepRun} from './dist/logic.js';

// ---- The camera: short, decaying, bounded however many blasts overlap --------------
const reach = (kicks, scale = 1, seconds = 4) => { const s = createShake(); let peak = 0, turn = 0, last = 0; for (let i = 0; i < seconds * 60; i++) { for (const k of kicks) if (k[0] === i) s.kick(k[1], k[2], k[3]); const o = s.update(1 / 60, scale), d = Math.hypot(o.x, o.y, o.z); peak = Math.max(peak, d); turn = Math.max(turn, Math.abs(o.pitch), Math.abs(o.yaw), Math.abs(o.roll)); if (d > .03) last = i / 60; } return {peak, turn, last, out: {...s.out}}; };
const one = reach([[0, 1, 0, 1]]), many = reach(Array.from({length: 30}, (_, i) => [i * 2, Math.cos(i), Math.sin(i), 1])), limit = Math.hypot(SHAKE.push + SHAKE.offset, SHAKE.push + SHAKE.offset * .8, SHAKE.push + SHAKE.offset * .5);
assert(one.peak > .35 && one.peak < 1.6, `one hit moves ${one.peak}`); assert(one.last < 1.6, `calm again after ${one.last} s`); assert(many.peak <= limit && many.turn <= SHAKE.angle + 1e-9, 'thirty overlapping hits stay inside the limits'); assert(many.last < 3.2);
const quiet = reach([[0, 1, 0, 1]], SHAKE.reduced); assert(quiet.peak < one.peak * .3 && quiet.turn < one.turn * .3); assert.equal(reach([[0, 1, 0, 1]], 0).peak, 0);
{ const s = createShake(); s.kick(1, 0, 1); for (let i = 0; i < 4; i++) s.update(1 / 60); assert(s.out.x > .1, 'pushed away from the blast'); const a = createShake(), b = createShake(); a.kick(0, 1, 1); b.kick(0, 1, 1); for (let i = 0; i < 30; i++) a.update(1 / 60); for (let i = 0; i < 60; i++) b.update(1 / 120); assert(Math.abs(a.trauma - b.trauma) < .02, 'the same at any frame rate'); }
assert.equal(nearness(5), 1); assert.equal(nearness(60), 0); assert(nearness(15) > nearness(30));
const store = v => ({getItem: () => v}); assert.equal(shakeChoice({search: '?shake=reduced'}), 'reduced'); assert.equal(shakeChoice({search: ''}, store('reduced')), 'reduced'); assert.equal(shakeChoice({search: ''}, store(null)), 'full'); assert.equal(shakeChoice({search: '?shake=full'}, store('reduced')), 'full');

// ---- The scene -----------------------------------------------------------------------
function stage({quality = 'high'} = {}) {
  const scene = new THREE.Scene(), ship = new THREE.Group(), camera = new THREE.PerspectiveCamera(), effects = new HazardEffects(scene), drops = [], hullMesh = new THREE.Mesh(new THREE.BoxGeometry(.2, .1, 1), new THREE.MeshStandardMaterial()); hullMesh.name = 'patrol_hull'; hullMesh.scale.setScalar(14); hullMesh.position.y = .3; const group = new THREE.Group(); group.add(hullMesh); ship.add(group); scene.add(ship);
  const uniforms = {uTime: {value: 0}, uAnchor: {value: new THREE.Vector2()}, uWaterLevel: {value: -.38}, uPhase: {value: new Float32Array(8)}, uPower: {value: 1}}, sea = {enabled: true, reduced: false, uniforms, hull: {vr: 0, vy: 0, vp: 0}, waterAt: () => -.3, spray: {emit: d => drops.push(d)}}, assets = {enabled: true, vessel: true, models: {vessel: {group}}};
  return {scene, ship, camera, effects, sea, assets, drops, feedback: createImpactFeedback(THREE, {assets, sea, waves: seaGLSL(), scene, ship, camera, effects, soundscape: null, quality})};
}
const run = {x: 0, z: 0, heading: 0, speed: 10, health: 2, time: 10}, dark = e => e.particles.filter(p => p.life > 0 && p.kind === 2).length, fire = e => e.particles.filter(p => p.life > 0 && p.kind === 0).length;
for (const quality of ['high', 'mobile']) {
  const s = stage({quality}), f = s.feedback; f.update(1 / 60, run); const frozen = JSON.stringify(run); const far = f.missile(run, {x: 70, z: 0}, false); assert.equal(far.near, 0); f.holdCamera(1 / 60); assert.equal(s.camera.position.length(), 0, 'a distant splash does not move the camera'); assert.equal(dark(s.effects), 0); assert(s.drops.length > 5);
  const near = f.missile(run, {x: 16, z: 0}, false); assert(near.near > .5); assert.equal(dark(s.effects), 0, 'a near miss shows no dark smoke'); assert(!f.marks.some(m => m.visible), 'and leaves no burn'); assert(s.sea.hull.vr !== 0); f.holdCamera(1 / 60); f.holdCamera(1 / 60);
  for (let i = 0; i < 40; i++) f.update(1 / 60, run); const thrown = s.drops.filter(d => Math.abs(d.x - 16) < 3); assert(thrown.reduce((a, d) => a + d.vx, 0) / thrown.length < -.2, 'its water leans towards the ship'); assert.equal(JSON.stringify(run), frozen, 'the run is only read');
  // Two columns are never the same.
  const shape = () => { s.drops.length = 0; f.missile(run, {x: 90, z: 0}, false); for (let i = 0; i < 40; i++) f.update(1 / 60, run); return [s.drops.length, Math.max(...s.drops.map(d => d.vy)).toFixed(3)].join(); }; assert.notEqual(shape(), shape());
}
{ const s = stage(), f = s.feedback, hurt = {...run, health: 1}; f.update(1 / 60, run); f.missile(hurt, {x: 5, z: 0}, true); assert(dark(s.effects) > 10 && fire(s.effects) > 8); assert.equal(f.marks.filter(m => m.visible).length, 1); f.update(1 / 60, hurt); assert(f.light.intensity > 50); s.camera.position.set(1, 2, 3); f.holdCamera(1 / 60); assert(s.camera.position.distanceTo(new THREE.Vector3(1, 2, 3)) > .01); f.release(); assert.deepEqual(s.camera.position.toArray(), [1, 2, 3], 'the camera is handed back exactly'); f.holdCamera(1 / 60); s.camera.position.set(7, 7, 7); f.release(); assert.deepEqual(s.camera.position.toArray(), [7, 7, 7], 'unless the game has placed it anew');
  for (let i = 0; i < 90; i++) f.update(1 / 60, hurt); assert.equal(f.light.intensity, 0, 'the flash is brief'); const lost = {...run, health: 0}; f.missile(lost, {x: -5, z: 2}, true); f.update(1 / 60, lost); assert.equal(f.marks.filter(m => m.visible).length, 2, 'one burn for every life'); f.update(1 / 60, hurt); assert.equal(f.marks.filter(m => m.visible).length, 1, 'a repair cleans one'); f.reset(); assert(!f.marks.some(m => m.visible) && f.shake.trauma === 0);
  f.missile(hurt, {x: 5, z: 0}, true); s.sea.enabled = false; assert.equal(f.active, false); f.update(1 / 60, hurt); assert(!f.marks.some(m => m.visible) && f.light.intensity === 0, 'nothing is left when the comparison is switched off'); }
assert.equal(installImpactFeedback(THREE, {assets: null, sea: null}), null);

// ---- Sound: through the game's own volume, few voices, muffled only by a hit -------------
{
  const param = () => ({value: 0, events: [], setValueAtTime(v, t) { this.events.push([v, t]); }, linearRampToValueAtTime(v, t) { this.events.push([v, t]); }, exponentialRampToValueAtTime(v, t) { assert(v > 0); this.events.push([v, t]); }, cancelScheduledValues() { this.events = []; }}), made = [];
  const node = kind => { const n = {kind, to: [], frequency: param(), gain: param(), Q: param(), playbackRate: param(), connect(x) { n.to.push(x); }, disconnect() { n.to = []; }, start() {}, stop() {}}; made.push(n); return n; };
  const ctx = {state: 'running', currentTime: 1, sampleRate: 8000, createBuffer: (c, l) => ({getChannelData: () => new Float32Array(l)}), createBufferSource: () => node('noise'), createBiquadFilter: () => node('filter'), createGain: () => node('gain'), createOscillator: () => node('tone')}, limiter = {...node('limiter'), threshold: {}, ratio: {}}, master = node('master'); master.connect(limiter);
  const soundscape = {ctx, master, nodes: [master, limiter], paused: false, muted: false}, blast = createBlastSound(soundscape, () => .5);
  soundscape.muted = true; assert.equal(blast.play({hit: true}), false, 'silent while muted'); soundscape.muted = false; assert.equal(blast.play({distance: 20}), true); const veil = master.to[0]; assert.equal(veil.kind, 'filter'); assert.equal(veil.to[0], limiter, 'the limiter stays last'); assert.equal(veil.frequency.events.length, 0, 'a miss does not muffle'); blast.play({hit: true}); const e = veil.frequency.events; assert(Math.min(...e.map(x => x[0])) < 900 && e.at(-1)[0] === 20000 && e.at(-1)[1] - 1 < 2, 'muffled, then back within two seconds');
  assert(made.some(n => n.kind === 'tone' && n.frequency.events[0][0] < 90), 'low weight'); blast.play({hit: true}); blast.play({hit: true}); assert.equal(blast.play({hit: true}), false, 'at most four blasts at once'); assert.equal(createBlastSound(soundscape, () => .5).play({distance: 900}), false, 'too far to hear'); assert.equal(createBlastSound(null, () => .5).play({}), false);
}
// The same voyage steps identically whatever the picture does: the module is not known to the simulation.
const source = await fs.readFile('dist/impact-feedback.js', 'utf8'); assert(!/from '\.\/logic|stepRun|replay\.js|run\.(x|z|speed|health|heading|time|hits)\s*[-+*]?=[^=]/.test(source)); assert(!/impact-feedback/.test(await fs.readFile('dist/logic.js', 'utf8')));
const a = createRun({supportSeed: 3}); for (let i = 0; i < 300; i++) stepRun(a, {throttle: 1, steer: 0}, 1 / 60); assert(a.z < 0);
console.log('PASS: hits, near misses and splashes: bounded camera shake with a reduced setting, no false damage, burns that match the lives lost, and sound inside the game\'s own volume.');
