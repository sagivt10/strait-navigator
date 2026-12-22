import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import * as THREE from './dist/vendor/three.module.js';
import {IGNITION, SMOKE_LIFE, createOrdnance, flight, installOrdnance} from './dist/ordnance-visuals.js';
import {createSupportVisuals} from './dist/support-visuals.js';
import {HazardEffects} from './dist/effects.js';
import {seaGLSL} from './dist/sea-state.js';

const m = {id: 4, start: 10, impactAt: 13.2, fromX: 70, fromZ: -90, x: 5, z: -60, radius: 10, resolved: false, intercepted: false};
assert.equal(flight(m, 10.5).flying, false, 'waits for its motor'); assert(flight(m, 11).flying); assert.equal(flight(m, 13.3).flying, false); assert(Math.abs(flight(m, 13.2).age - (3.2 - IGNITION)) < 1e-9);
const cut = flight({...m, intercepted: true, interceptedAt: 12}, 12.5); assert(Math.abs(cut.stop - 1.3) < 1e-9 && !cut.flying, 'smoke ends where the shield stopped it');

function stage(quality = 'high') {
  const scene = new THREE.Scene(), ship = new THREE.Group(); scene.add(ship); const support = createSupportVisuals(THREE, {scene}), effects = new HazardEffects(scene), drops = [], heard = [];
  const sea = {enabled: true, uniforms: {uTime: {value: 0}, uAnchor: {value: new THREE.Vector2()}, uWaterLevel: {value: -.38}, uPhase: {value: new Float32Array(8)}, uPower: {value: 1}}, waterAt: () => -.3, spray: {emit: d => drops.push(d)}}, assets = {enabled: true};
  const ordnance = createOrdnance(THREE, {assets, sea, waves: seaGLSL(), scene, ship, support, effects, quality, blast: {splash: (...a) => heard.push(['splash', ...a.slice(1)]), launch: d => heard.push(['launch', d])}}); return {scene, ship, support, effects, sea, assets, drops, heard, ordnance};
}
const marker = () => { const g = new THREE.Group(); g.add(new THREE.Mesh(), new THREE.Mesh(), new THREE.Mesh()); g.visible = false; return {g}; };
const blank = {x: 0, z: 0, heading: 0, time: 10, state: 'playing', supportPending: null, supportDrop: null, lastSupportPickup: null};

for (const quality of ['high', 'mobile']) { // a missile from launch to splash
  const s = stage(quality), o = s.ordnance, v = marker(), run = {...blank}, frozen = JSON.stringify(m); for (let i = 0; i < 4; i++) o.update(1 / 60, run, 'playing'); o.fly(m, v, run); assert(!o.bodies.some(b => b.g.visible)); assert(!o.ribbons.some(r => r.m));
  run.time = 10.9; v.g.visible = true; v.g.position.set(1, 2, 3); v.g.quaternion.setFromAxisAngle(new THREE.Vector3(1, 0, 0), .4); o.fly(m, v, run); o.update(1 / 60, run, 'playing'); const b = o.bodies.find(x => x.owner === v), r = o.ribbons.find(x => x.m); assert(b.g.visible && b.g.position.equals(v.g.position) && b.g.quaternion.equals(v.g.quaternion), 'flies exactly where the game puts it'); assert(v.g.children.every(c => !c.visible)); assert(Math.abs(r.u.uAge.value - .2) < 1e-9); assert.equal(s.heard.filter(h => h[0] === 'launch').length, 1);
  const held = r.u.uAge.value; o.fly(m, v, run); o.update(1 / 60, run, 'paused'); assert.equal(r.u.uAge.value, held, 'a pause freezes the smoke'); assert.equal(s.heard.length, 1, 'one launch each');
  run.time = 13.3; v.g.visible = false; o.fly(m, v, run); o.update(1 / 60, run, 'playing'); assert(!b.g.visible && r.mesh.visible, 'the smoke outlives the missile'); o.release(v); assert.equal(b.owner, null); assert(v.g.children.every(c => c.visible)); run.time = 13.2 + SMOKE_LIFE + .1; o.update(1 / 60, run, 'playing'); assert(!r.mesh.visible && r.m === null); assert.equal(JSON.stringify(m), frozen, 'the missile is only read');
  // More flights than the game ever has at once: nothing is created, nothing breaks.
  const count = s.scene.children.length; run.time = 20; for (let i = 0; i < 12; i++) { const k = marker(); k.g.visible = true; o.fly({...m, id: 50 + i, start: 18.5, impactAt: 21.7}, k, run); } assert.equal(s.scene.children.length, count); assert(o.ribbons.every(x => x.m)); o.reset(); assert(o.ribbons.every(x => !x.m && !x.mesh.visible) && o.bodies.every(x => !x.owner && !x.g.visible));
}
{ // a crate from the aircraft to the deck, in every colour
  const s = stage(), o = s.ordnance, tint = new Set(), game = (run, state = 'playing') => { s.support.update(run, state); o.update(1 / 60, run, state); };
  for (const kind of ['boost', 'intercept', 'health', 'shield']) { const run = {...blank, time: 11, supportPending: {id: 1, kind, at: 10, deliverAt: 13, x: 4, z: -40}}; game(run); assert(o.crate.visible && o.chute.visible); assert(!s.support.root.getObjectByName('support-crate').visible && !s.support.root.getObjectByName('support-canopy').visible); assert(s.support.root.getObjectByName('support-kind-badge').visible && s.support.root.getObjectByName('support-collection-ring').visible, 'badge and ring stay'); tint.add(o.crate.children[1].material.color.getHexString()); } assert.equal(tint.size, 4, 'each kind keeps its own colour');
  const payload = s.support.root.getObjectByName('support-payload'), at = t => { game({...blank, time: t, supportPending: {id: 1, kind: 'boost', at: 10, deliverAt: 13, x: 4, z: -40}}); return payload.position.clone(); }; for (let t = 10; t < 13; t += .05) assert(Math.abs(at(t).x - 4) < 1.01, 'never drifts far'); assert(Math.abs(at(12.99).x - 4) < .02, 'comes down in the middle of its ring'); assert(Math.hypot(payload.rotation.x, payload.rotation.z) < .02);
  const run = {...blank, time: 13.05, supportDrop: {id: 1, kind: 'boost', x: 4, z: -40, spawnedAt: 13, expiresAt: 25, radius: 8}}; game(run); assert.equal(s.heard.filter(h => h[0] === 'splash').length, 1); assert(o.skirt.visible && o.chute.visible); assert.equal(s.support.root.getObjectByName('support-kind-badge').material.depthTest, false, 'the canopy cannot hide the badge'); game(run); assert.equal(s.heard.length, 1); run.time = 16; game(run); assert(!o.chute.visible && o.skirt.visible); assert.equal(s.support.root.getObjectByName('support-kind-badge').material.depthTest, true);
  const taken = {...blank, time: 17.1, x: 2, z: -38, lastSupportPickup: {id: 1, kind: 'boost', at: 17, x: 4, z: -40}}; s.ship.position.set(2, 0, -38); s.ship.updateMatrixWorld(); game(taken); assert(o.carried.visible && s.drops.length > 5); const glow = s.effects.particles.filter(p => p.life > 0 && p.kind === 0); assert(glow.length > 10 && glow.every(p => p.r > p.b), 'motes in the crate\'s gold'); taken.time = 17.6; game(taken); assert(o.carried.position.distanceTo(s.ship.position) < 5, 'it lands on deck'); taken.time = 17.7; game(taken); assert(!o.carried.visible);
  s.assets.enabled = false; run.time = 14; game(run); assert(s.support.root.getObjectByName('support-crate').visible && !o.crate.visible && !o.skirt.visible, 'the original returns when the models are switched off'); o.dispose(); assert(!payload.getObjectByName('supply-crate'));
}
assert.equal(installOrdnance(THREE, {assets: null, sea: null, support: null}), null);
const source = await fs.readFile('dist/ordnance-visuals.js', 'utf8'); assert(!/from '|stepRun|fetch\(|\.glb/.test(source), 'no simulation, no downloads');
console.log('PASS: missiles and their smoke follow the game\'s own path from launch to splash, and crates keep kind, badge, ring and landing place from the aircraft to the deck.');
