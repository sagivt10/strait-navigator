import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import * as THREE from './dist/vendor/three.module.js';
import {HARBOUR, MODELS, VESSEL, assetsRequested, createSceneAssets, cutPart, installSceneAssets} from './dist/scene-assets.js';
import {CAPTAIN_CLIPS} from './dist/captain-mount.js';
import {DOCK, channelAt, COURSE_LENGTH, MISSILE_ZONES, createRun} from './dist/logic.js';

// ---- Off unless asked for, and only on this machine ----
const at = (hostname, search) => ({hostname, search});
assert.equal(assetsRequested(at('localhost', '?coast=cinematic&assets=new')), true);
for (const place of [at('localhost', ''), at('localhost', '?assets=old'), at('strait.example', '?look=classic&assets=new'), at('localhost.example', '?look=classic'), undefined]) assert.equal(assetsRequested(place), false);
for (const place of [at('strait.example', ''), at('localhost.example', '?assets=old'), at('localhost', '?look=public')]) assert.equal(assetsRequested(place), true, 'the public look');
assert.equal(installSceneAssets(THREE, {comparison: null, hero: {}, requested: true}), null);
assert.equal(installSceneAssets(THREE, {comparison: {}, hero: null, requested: true}), null);
assert.equal(installSceneAssets(THREE, {comparison: {}, hero: {}, requested: false}), null);

// ---- Cutting a part out keeps the surface whole ----
const area = (g, only) => { let sum = 0; const p = g.attributes.position, part = g.attributes.aPart, a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(); for (let i = 0; i < g.index.count; i += 3) { const v = [0, 1, 2].map(k => g.index.getX(i + k)); if (only !== undefined && part && !!part.getZ(v[0]) !== only) continue; a.fromBufferAttribute(p, v[0]); b.fromBufferAttribute(p, v[1]); c.fromBufferAttribute(p, v[2]); sum += b.sub(a).cross(c.sub(a)).length() / 2; } return sum; };
{
  const ball = new THREE.SphereGeometry(1, 24, 16), field = (x, y) => .3 - y, cut = cutPart(THREE, ball, field, [.1, .2, 1, 0]);
  assert(Math.abs(area(cut) - area(ball)) < 1e-4, 'no surface lost or doubled');
  const p = cut.attributes.position, part = cut.attributes.aPart; let moving = 0;
  for (let i = 0; i < cut.index.count; i += 3) { const turns = [0, 1, 2].map(k => part.getZ(cut.index.getX(i + k))); assert(turns.every(t => t === turns[0]), 'a triangle belongs to one side'); moving += turns[0]; }
  assert(moving > 0);
  for (let i = 0; i < p.count; i++) { const f = field(p.getX(i), p.getY(i)); if (part.getZ(i)) { assert(f < 1e-5); assert.deepEqual([part.getX(i), part.getY(i)].map(v => +v.toFixed(5)), [.1, .2]); } else assert(f > -1e-5); }
  for (let i = 0; i < cut.attributes.uv.count; i++) assert(cut.attributes.uv.getX(i) >= -1e-6 && cut.attributes.uv.getX(i) <= 1 + 1e-6);
  const twice = cutPart(THREE, cut, (x, y, z) => .2 - x, [9, 9, 1, 1]); assert(Math.abs(area(twice) - area(ball)) < 1e-4); assert(area(twice, true) > area(cut, true));
}

// ---- The files that ship with the game ----
const jpeg = b => { for (let i = 2; i < b.length;) { const m = b[i + 1], n = b.readUInt16BE(i + 2); if (m >= 0xc0 && m <= 0xc2) return [b.readUInt16BE(i + 7), b.readUInt16BE(i + 5)]; i += 2 + n; } };
const png = b => [b.readUInt32BE(16), b.readUInt32BE(20)];
const totals = {high: 0, mobile: 0};
for (const [name, files] of Object.entries(MODELS)) for (const tier of ['high', 'mobile']) {
  const file = await fs.readFile(`dist/models/${files[tier]}`), n = file.readUInt32LE(12), json = JSON.parse(file.subarray(20, 20 + n)), bin = file.subarray(28 + n), mesh = json.meshes[0].primitives[0]; totals[tier] += file.length;
  assert.equal(file.toString('latin1', 0, 4), 'glTF'); assert.equal(file.readUInt32LE(8), file.length); assert.deepEqual(json.extensionsRequired || [], [], `${name}: no decoder needed`);
  assert(json.meshes.length === 1 && json.meshes[0].primitives.length === 1, name); for (const a of ['POSITION', 'NORMAL', 'TEXCOORD_0']) assert(a in mesh.attributes, `${name} ${a}`);
  const material = json.materials[mesh.material]; assert(material.normalTexture && material.pbrMetallicRoughness.baseColorTexture && material.pbrMetallicRoughness.metallicRoughnessTexture, `${name} keeps its PBR maps`);
  const triangles = json.accessors[mesh.indices].count / 3, limit = name === 'captain' ? {high: [20000, 25000], mobile: [20000, 25000]}[tier] : name === 'vessel' ? {high: [45000, 60000, 2048], mobile: [15000, 25000, 1024]}[tier] : {high: [4000, 10000, 1024], mobile: [2000, 6000, 512]}[tier];
  assert(triangles >= limit[0] && triangles <= limit[1], `${name} ${tier}: ${triangles}`); assert(file.length <= 5e6, `${name} ${tier}: ${file.length}`);
  for (const image of json.images) { const v = json.bufferViews[image.bufferView], data = bin.subarray(v.byteOffset || 0, (v.byteOffset || 0) + v.byteLength), size = data[0] === 0x89 ? png(data) : jpeg(data); if (limit[2]) assert.deepEqual(size, [limit[2], limit[2]], `${name} ${tier}`); else assert(size[0] <= {high: 2048, mobile: 512}[tier]); }
  if (name === 'vessel') { const {min, max} = json.accessors[mesh.attributes.POSITION], s = VESSEL.length; assert((max[2] - min[2]) * s <= 14.01, 'inside a warning circle only when the game says so'); assert((max[0] - min[0]) * s <= 4.4, 'fits the berth'); assert((max[1] - VESSEL.waterline) * s < 6.5, 'mast does not hide the route'); }
}
assert(totals.high < 12e6 && totals.mobile < 6e6, JSON.stringify(totals));
for (const file of await fs.readdir('dist/models')) assert((await fs.stat(`dist/models/${file}`)).size < 5e6, 'the 188 MB original must never be here');

// ---- A whole scene, with stand-in meshes ----
const fake = () => { const root = new THREE.Group(), g = new THREE.BoxGeometry(.3, .5, 1, 4, 8, 8).translate(0, .25, 0), m = new THREE.MeshStandardMaterial(); m.map = new THREE.Texture(); root.add(new THREE.Mesh(g, m)); return root; };
function world(skip = []) {
  const scene = new THREE.Group(), ship = new THREE.Group(), captain = new THREE.Group(), old = new THREE.Group(), flag = new THREE.Group(), harbor = new THREE.Group(), mooring = new THREE.Group(); ship.scale.set(1.09, 1, 1.14); captain.position.set(0, 1.65, 3.55); captain.scale.setScalar(.8 * .62); ship.add(old, flag, captain); mooring.add(new THREE.Group()); harbor.position.set(58, 0, -COURSE_LENGTH); scene.add(ship);
  const standard = new THREE.Group(), hero = {battery: new THREE.Group(), solid: new THREE.MeshStandardMaterial(), uniforms: {uShip: {value: new THREE.Vector4()}, uFloat: {value: new THREE.Vector3()}}, hull: null, harbour: standard, asked: null, footing: () => new THREE.BoxGeometry(), makeHarbour(o) { this.asked = o; return new THREE.Group(); }, setHarbour(v) { this.harbour = v || standard; }, setHull(v) { this.hull = v; }};
  const sea = {enabled: true, form: null, waterAt: (x, z) => Math.sin(x + z) * .2 - .38, setHull(v) { this.form = v; }};
  const drones = [0, 1].map(i => { const g = new THREE.Group(), body = new THREE.Mesh(), label = new THREE.Sprite(), light = new THREE.Mesh(); light.position.set(0, -.7, -.85); g.position.set(i * 20, 26, -230); g.add(body, light, label); scene.add(g); return {g, light, body, label}; });
  const set = createSceneAssets(THREE, {hero, sea, scene, ship, captain, drones, zones: MISSILE_ZONES, channelAt, harbor, mooring, dock: DOCK}); for (const name of Object.keys(MODELS)) if (name !== 'captain' && !skip.includes(name)) set.add(name, fake());
  return {scene, ship, captain, old, flag, harbor, mooring, hero, sea, drones, set, standard};
}
const warn = console.warn; console.warn = () => {};
try {
  const w = world(), {set, ship, captain, hero, sea} = w, run = createRun({supportSeed: 7}), before = JSON.stringify(run);
  set.show(true, true, 'now'); assert(set.enabled && set.vessel); assert.deepEqual(set.failed, []); assert.deepEqual(ship.scale.toArray(), [1, 1, 1], 'never stretched'); assert(!w.old.visible && !w.flag.visible); assert.equal(sea.form, VESSEL.sea); assert.equal(hero.hull, VESSEL.hull); assert.equal(hero.battery.visible, false);
  assert.deepEqual(hero.asked.without, {houses: true, crane: true, dhows: true}); assert(hero.asked.solids.length >= HARBOUR.houses.length, 'new buildings cast the baked shadows');
  for (const name of ['captain_anchor', 'wake_stern', 'spray_bow_L', 'spray_bow_R', 'mooring_L', 'mooring_R']) assert(set.anchors[name]?.isObject3D && ship.getObjectByName(name), name);
  const a = Object.fromEntries(Object.entries(set.anchors).map(([k, o]) => [k, o.position])); assert(a.spray_bow_L.x < 0 && a.spray_bow_R.x > 0 && a.spray_bow_L.z < -5 && a.wake_stern.z > 6 && a.mooring_L.x < 0 && a.mooring_R.x > 0 && a.captain_anchor.z > 3); assert(a.captain_anchor.y > -.46 + .6, 'the rear deck is dry at rest');
  // Feet on the deck and the right height at every size. A figure is 4.31 tall inside its holder.
  const feet = new THREE.Vector3(), top = new THREE.Vector3(), deck = new THREE.Vector3();
  for (const [size, tall] of [['now', 4.31 * .8 * .62], ['1', .7], ['1.5', 1.05], ['2', 1.4]]) { set.show(true, true, size); w.scene.updateMatrixWorld(true); captain.localToWorld(feet.set(0, 0, 0)); captain.localToWorld(top.set(0, 4.31, 0)); set.anchors.captain_anchor.getWorldPosition(deck); assert(feet.distanceTo(deck) < 1e-6, size); assert(Math.abs(top.y - feet.y - tall) < .01, `${size}: ${top.y - feet.y}`); }
  // Frames: nothing in the run changes; drones, guns, boats and cranes move.
  const guns = set.models.turret.guns, pose = set.models.crane.mesh.userData.pose, turn = () => pose.getX(0); run.missiles = [{id: 1, zoneIndex: 0, start: 0, x: channelAt(-620).center, z: -620, fromX: guns[0].x, fromZ: guns[0].z, resolved: false}]; run.time = 1; run.z = -600; const frozen = JSON.stringify(run);
  const m0 = new THREE.Matrix4(), m1 = new THREE.Matrix4(); set.update(1 / 60, 1, run, 'playing'); assert(guns[0].kick > .5 && guns.slice(1).every(g => g.kick === 0), 'only the gun that fired recoils'); run.z = -1500; const z = JSON.stringify({...JSON.parse(frozen), z: -1500});
  set.update(1 / 60, 1, run, 'playing'); set.models.dhow.mesh.getMatrixAt(0, m0); const crane = turn(); for (let i = 0; i < 120; i++) { w.drones[0].g.position.x += .1; set.update(1 / 60, 1 + i / 60, run, 'playing'); } set.models.dhow.mesh.getMatrixAt(0, m1);
  assert(!m0.equals(m1) && turn() !== crane); const bank = set.models.drone.craft[0].mesh.rotation.z; assert(bank < -.05 && bank >= -.3); assert.equal(JSON.stringify(run), z, 'the run is only read');
  assert(w.drones[0].light.visible && w.drones[0].label.visible, 'lock light and ×2 label stay'); for (const m of [m0, m1]) assert(m.elements.every(Number.isFinite));
  // Docking slides the slimmer hull onto the fenders, and the water with it.
  ship.position.x = run.x = DOCK.x; run.dockProgress = 1; set.update(1 / 60, 3, run, 'won'); assert(Math.abs(ship.position.x - DOCK.x - VESSEL.berth) < 1e-9); assert.equal(hero.uniforms.uShip.value.x, ship.position.x); assert(set.models.vessel.lines.visible);
  const side = DOCK.x + VESSEL.berth + .114 * VESSEL.length, pier = w.harbor.position.x + (DOCK.x - w.harbor.position.x) + 3; assert(side < pier, 'never inside the pier');

  // The next captain only needs feet at the origin, Y up, facing -Z, in metres.
  const next = new THREE.Group(), body = new THREE.Mesh(new THREE.BoxGeometry(.5, 1.8, .3).translate(0, .9, 0)); body.name = 'person'; next.add(body); const clips = ['idle', 'hit', 'victory', 'unknown'].map(n => new THREE.AnimationClip(n, .5, [new THREE.NumberKeyframeTrack('person.position[y]', [0, .5], [0, .1])]));
  set.show(true, true, '2'); assert.deepEqual(set.captain.attach({scene: next, animations: clips}), ['idle', 'hit', 'victory']); assert.equal(captain.visible, false); w.scene.updateMatrixWorld(true); const box = new THREE.Box3().setFromObject(next); assert(Math.abs(box.max.y - box.min.y - 1.4) < .06, `${box.max.y - box.min.y}`);
  const r2 = {...run, hits: 0}; set.captain.update(.01, r2, 'playing'); assert.equal(set.captain.clip, 'idle'); set.captain.update(.01, {...r2, hits: 1}, 'playing'); assert.equal(set.captain.clip, 'hit'); for (let i = 0; i < 70; i++) set.captain.update(.01, {...r2, hits: 1}, 'playing'); assert.equal(set.captain.clip, 'idle'); set.captain.update(.01, r2, 'won'); assert.equal(set.captain.clip, 'victory'); set.captain.detach(); assert.equal(captain.visible, true); assert('idle' in CAPTAIN_CLIPS);

  // Original vessel with the new scenery, then everything back.
  set.show(true, false); assert(!set.vessel && w.old.visible && w.flag.visible && captain.parent === ship && sea.form === null && hero.hull === null); assert.deepEqual(ship.scale.toArray(), [1.09, 1, 1.14]);
  set.show(false); assert(hero.battery.visible && hero.harbour === w.standard && !set.root.visible && w.drones[0].body.visible); assert.deepEqual(w.drones[0].light.position.toArray(), [0, -.7, -.85]); assert.deepEqual(captain.position.toArray(), [0, 1.65, 3.55]); assert.equal(w.mooring.children[0].visible, true);
  set.dispose(); assert.equal(ship.children.length, 3); assert.equal(JSON.stringify(createRun({supportSeed: 7})), before);

  // Any missing file leaves that one object as it was.
  for (const name of Object.keys(MODELS).filter(n => n !== 'captain')) { const b = world([name]); b.set.show(true, true, 'now'); for (const state of ['playing', 'won']) b.set.update(1 / 60, 1, {...createRun(), z: -1600}, state); if (name === 'vessel') assert(b.old.visible && !b.set.vessel && b.captain.parent === b.ship); if (name === 'turret') assert(b.hero.battery.visible); if (name === 'drone') assert(b.drones[0].body.visible); if (name === 'house') assert.equal(b.hero.asked.without.houses, false); }
  // A failed download is reported, never fatal, and the wait always ends.
  { const b = world(Object.keys(MODELS)), follow = []; const done = installSceneAssets(THREE, {comparison: {attach: f => { follow.push(f); f(true); }}, hero: b.hero, requested: true, loader: {loadAsync: p => p.includes('crane') ? Promise.reject(new Error('gone')) : Promise.resolve({scene: fake()})}, sea: b.sea, scene: b.scene, ship: b.ship, captain: b.captain, drones: b.drones, zones: MISSILE_ZONES, channelAt, harbor: b.harbor, mooring: b.mooring, dock: DOCK}); await done.ready; assert.deepEqual(done.failed, ['crane', 'captain'], 'a file without a skeleton is refused and the old captain stays'); assert(b.captain.visible); assert(done.vessel && b.hero.asked.without.crane === false); follow[0](false); assert(!done.enabled && b.old.visible); follow[0](true); assert(done.vessel); }
} finally { console.warn = warn; }
console.log('PASS: modelled assets are localhost-only, inside their budgets, reversible, read the run without changing it, survive missing files, and the captain socket accepts a metre-scale replacement.');
