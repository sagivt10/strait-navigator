import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import * as THREE from './dist/vendor/three.module.js';
import {CaptainAnimator} from './dist/captain-animation.js';
import {createCaptainFigure} from './dist/captain-v2.js';
import {CAPTAIN_HEIGHT, CAPTAIN_SIZE, createCaptainMount} from './dist/captain-mount.js';
import {VESSEL} from './dist/scene-assets.js';

/** The shipped file's real mesh, skeleton and weights, without its pictures. */
async function load(path, broken = null) {
  const file = await fs.readFile(path), n = file.readUInt32LE(12), json = JSON.parse(file.subarray(20, 20 + n)), bin = file.subarray(28 + n);
  const read = i => { const a = json.accessors[i], v = json.bufferViews[a.bufferView], size = {SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16}[a.type], T = {5121: Uint8Array, 5123: Uint16Array, 5125: Uint32Array, 5126: Float32Array}[a.componentType], at = (v.byteOffset || 0) + (a.byteOffset || 0); return new THREE.BufferAttribute(new T(bin.buffer.slice(bin.byteOffset + at, bin.byteOffset + at + a.count * size * T.BYTES_PER_ELEMENT)), size); };
  const skin = json.skins[0], nodes = json.nodes.map((d, i) => { const o = skin.joints.includes(i) ? new THREE.Bone() : d.mesh !== undefined ? null : new THREE.Group(); if (!o) return null; o.name = (d.name === broken ? 'other' : d.name).replace(':', ''); if (d.translation) o.position.fromArray(d.translation); if (d.rotation) o.quaternion.fromArray(d.rotation); if (d.scale) o.scale.fromArray(d.scale); return o; });
  const p = json.meshes[0].primitives[0], g = new THREE.BufferGeometry(); for (const [k, v] of [['position', 'POSITION'], ['normal', 'NORMAL'], ['skinIndex', 'JOINTS_0'], ['skinWeight', 'WEIGHTS_0']]) g.setAttribute(k, read(p.attributes[v])); g.setIndex(read(p.indices));
  const mesh = new THREE.SkinnedMesh(g, new THREE.MeshStandardMaterial({metalness: 1})); json.nodes.forEach((d, i) => { if (d.mesh !== undefined) nodes[i] = mesh; }); json.nodes.forEach((d, i) => { for (const c of d.children || []) nodes[i].add(nodes[c]); });
  const scene = new THREE.Group(); for (const i of json.scenes[0].nodes) scene.add(nodes[i]); scene.updateMatrixWorld(true); const inverse = read(skin.inverseBindMatrices); mesh.bind(new THREE.Skeleton(skin.joints.map(i => nodes[i]), skin.joints.map((_, k) => new THREE.Matrix4().fromArray(inverse.array, k * 16))), mesh.matrixWorld); return scene;
}
const v = new THREE.Vector3();
function bounds(mesh, root, only = null) { root.updateWorldMatrix(true, true); mesh.skeleton.update(); const back = root.matrixWorld.clone().invert(), box = new THREE.Box3(); for (let i = 0; i < mesh.geometry.attributes.position.count; i += 3) { mesh.getVertexPosition(i, v).applyMatrix4(mesh.matrixWorld).applyMatrix4(back); if (!only || only(v)) box.expandByPoint(v.clone()); } return box; }
const rig = () => { const holder = new THREE.Group(), arms = [new THREE.Group(), new THREE.Group()]; holder.position.set(0, 1.65, 3.55); holder.add(...arms); return {holder, arms, animator: new CaptainAnimator({root: holder, captainArms: arms, articulated: true})}; };

for (const path of ['dist/models/captain-v2-2k.glb', 'dist/models/captain-v2-mobile-512.glb']) {
  const {holder, arms, animator} = rig(), figure = createCaptainFigure(THREE, await load(path), {holder, arms, height: CAPTAIN_HEIGHT}), world = n => figure.bones[n].getWorldPosition(new THREE.Vector3()), step = (seconds, state, extra = {}, each) => { for (let i = 0, t = 0; t < seconds; i++, t += 1 / 60) { animator.update(1 / 60, step.t += 1 / 60, {state, speech: extra.speech || 0}); figure.update(1 / 60, {state, ...extra}); each?.(); } }; step.t = 0;
  figure.update(0, {}); let box = bounds(figure.mesh, figure.root); assert(box.max.y > 1.7 && box.max.y < 1.83, `stands ${box.max.y} m tall`); assert(Math.abs(box.min.y) < .02, 'feet on the deck');
  figure.root.updateWorldMatrix(true, true); assert(world('LeftToeBase').z < world('LeftFoot').z, 'faces forward'); assert(world('LeftHand').x < 0 && world('RightHand').x > 0, 'left is left'); assert.equal(figure.material.metalness, 0);
  step(1, 'playing'); figure.root.updateWorldMatrix(true, true); assert(world('LeftHand').y < world('LeftForeArm').y && world('RightHand').y < world('RightForeArm').y, 'arms hang, not the A-pose of the file'); assert(Math.abs(world('LeftHand').x) < .45);
  // Every state of the game, with the hardest roll: finite, grounded, and never out over the rail.
  const tilt = new THREE.Euler(.22, 0, .2); let reach = 0, low = 1, high = -1; const units = VESSEL.unitsPerMetre * CAPTAIN_SIZE, rail = .62; // the deck rail is .5 units high
  const watch = extra => { let i = 0; return () => { if (i++ % 9) return; const b = bounds(figure.mesh, figure.root); for (const k of 'xyz') assert(Number.isFinite(b.min[k]) && Number.isFinite(b.max[k])); const b2 = bounds(figure.mesh, figure.root, p => p.y * units < rail); reach = Math.max(reach, -b2.min.x, b2.max.x); low = Math.min(low, b.min.y); high = Math.max(high, b.min.y); }; };
  for (const event of ['incomingMissile', 'cleanDodge', 'hit']) { animator.reset(); assert(animator.trigger(event, 'playing')); step(.7, 'playing', {tilt, impact: 1}, watch()); if (event === 'incomingMissile') { figure.root.updateWorldMatrix(true, true); assert(world('LeftHand').y > world('Head').y && world('RightHand').y > world('Head').y, 'both hands up at the alarm'); } step(1.6, 'playing', {tilt}, watch()); }
  step(1, 'playing', {speech: 1, tilt}, watch()); step(1, 'won', {tilt}, watch()); figure.root.updateWorldMatrix(true, true); assert(world('RightHand').y < world('Neck').y, 'fists stay clear of the face'); step(.8, 'lost', {tilt}, watch());
  assert(low > -.05 && high < .1, `feet between ${low} and ${high}`); assert(reach > 0 && reach * units < 1.4, `below the rail's top he reaches ${reach * units} of 1.45`);
  holder.position.x = .3; holder.rotation.y = 1; figure.update(1 / 60, {}); assert(Math.abs(figure.floor.position.x - .3 * .84) < 1e-9 && figure.floor.rotation.y === 1, 'his shadow goes with him'); figure.update(1 / 60, {});
  // Pause freezes him; reset gives back the file's pose.
  const still = figure.bones.Head.quaternion.toArray(); step(.5, 'paused'); assert.deepEqual(figure.bones.Head.quaternion.toArray(), still); figure.reset(); box = bounds(figure.mesh, figure.root); assert(box.max.x > .5, 'arms out again');
  // Defeat scene (review voyages): the game lifts the right arm; the figure holds it up, faces forward and closes both hands.
  assert.equal(figure.fingers, 30, 'every finger and thumb joint of both hands');
  holder.rotation.set(0, 0, 0); holder.position.x = 0; figure.update(1 / 60, {}); figure.root.updateWorldMatrix(true, true);
  const palmSide = side => { const across = world(`${side}HandIndex1`).sub(world(`${side}HandPinky1`)), along = world(`${side}HandMiddle1`).sub(world(`${side}Hand`)), n = new THREE.Vector3().crossVectors(across, along).normalize(); return n.dot(world(`${side}HandThumb2`).sub(world(`${side}Hand`))) < 0 ? n.negate() : n; };
  const open = {}; for (const side of ['Left', 'Right']) for (const f of ['Index', 'Middle', 'Ring', 'Pinky']) open[side + f] = world(`${side}Hand${f}4`).distanceTo(world(`${side}Hand`));
  figure.pose.raise = figure.pose.fist = 1;
  for (let i = 0; i < 40; i++) { arms[1].rotation.set(-.15, 0, 2.7); figure.update(1 / 60, {state: 'lost'}); }
  figure.root.updateWorldMatrix(true, true);
  for (const side of ['Left', 'Right']) for (const f of ['Index', 'Middle', 'Ring', 'Pinky']) {
    const tip = world(`${side}Hand${f}4`), shut = tip.distanceTo(world(`${side}Hand`)) / open[side + f];
    assert(shut < .75, `${side} ${f} closes (${shut.toFixed(2)} of open)`);
  }
  for (const side of ['Left', 'Right']) { figure.root.updateWorldMatrix(true, true); const p = palmSide(side), tip = world(`${side}HandMiddle4`).sub(world(`${side}HandMiddle1`)); assert(tip.dot(p) > 0, `${side} fingers curl into the palm, not back`); }
  assert(world('RightHand').y > world('Head').y + .2 && world('RightForeArm').y > world('RightArm').y, `right arm up: hand ${world('RightHand').y.toFixed(2)} m, head ${world('Head').y.toFixed(2)} m`);
  assert(world('LeftHand').y < world('LeftForeArm').y, 'left arm stays down');
  figure.reset(); figure.update(1 / 60, {}); figure.root.updateWorldMatrix(true, true);
  assert(world('RightHandMiddle4').distanceTo(world('RightHand')) / open.RightMiddle > .95, 'reset opens the hands');
  assert(figure.pose.raise === 0 && figure.pose.fist === 0, 'reset clears the pose');
}
await assert.rejects(async () => createCaptainFigure(THREE, await load('dist/models/captain-v2-2k.glb', 'mixamorig:LeftForeArm'), rig()), /LeftForeArm/);

// On and off the ship: the old captain comes back exactly as he was, and keeps driving the gestures meanwhile.
{
  const {holder, arms} = rig(), ship = new THREE.Group(), anchor = new THREE.Group(); holder.scale.setScalar(.8 * .62); anchor.position.set(0, .4, 4); ship.add(anchor, holder); const mount = createCaptainMount(THREE, {anchor, captain: holder, home: ship, unitsPerMetre: VESSEL.unitsPerMetre}), figure = createCaptainFigure(THREE, await load('dist/models/captain-v2-2k.glb'), {holder, arms});
  mount.wear(figure); mount.use(true, 'now'); assert.equal(holder.visible, false); mount.update(1 / 60, {hits: 0}, 'playing', {}); const run = Object.freeze({hits: 1}); mount.update(1 / 60, run, 'playing', {tilt: new THREE.Euler(.1, 0, .1), impact: .5}); ship.updateMatrixWorld(true); const feet = figure.root.getWorldPosition(new THREE.Vector3()); assert(feet.distanceTo(anchor.position) < 1e-9, 'stands on the anchor'); assert(Math.abs(anchor.scale.y - VESSEL.unitsPerMetre * CAPTAIN_SIZE) < 1e-9);
  ship.position.set(5, 1, -90); ship.rotation.set(.1, .5, .1); ship.updateMatrixWorld(true); assert(figure.root.getWorldPosition(new THREE.Vector3()).distanceTo(anchor.getWorldPosition(new THREE.Vector3())) < 1e-9, 'moves with the ship');
  mount.wear(null); mount.use(true, 'now'); assert.equal(holder.visible, true); assert.equal(figure.root.parent, null); mount.use(false); assert.equal(holder.parent, ship); assert.deepEqual(holder.position.toArray(), [0, 1.65, 3.55]);
}
console.log('PASS: Captain V2 stands 1.8 m tall on the deck facing forward, follows every existing gesture, keeps his feet down and inside the rails, and gives way to the original captain.');
