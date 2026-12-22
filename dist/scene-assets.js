/**
 * Modelled assets. Part of the public look; on localhost ?coast=cinematic&sea=dynamic&assets=new.
 *
 * Patrol vessel, drones, shore turrets, dhows, harbour houses and cranes. Each
 * file is loaded once and shared by every copy. Moving parts (rotors, radar,
 * turret head and barrel, crane cab) are cut out of the one-piece meshes here and
 * turned in the vertex shader, so a whole model stays a single draw. Captain V2 stands
 * on the patrol vessel; the original captain stays selectable.
 *
 * Cosmetic only. It reads the run and never writes to it. If a file is missing,
 * that one object keeps its previous look. Keys: N all models, B vessel, J captain, M captain size.
 */
import {createPanel} from './sea-motion.js';
import {createCaptainMount} from './captain-mount.js';
import {createCaptainFigure} from './captain-v2.js';
import {PUBLIC_FIGURE, lookFor} from './presentation.js';

export const MODELS = Object.freeze({
  vessel: {high: 'patrol-vessel-v1-desktop-2k.glb', mobile: 'patrol-vessel-v1-mobile-1k.glb'},
  drone: {high: 'D01-drone-v1-1k.glb', mobile: 'D01-drone-v1-mobile-512.glb'},
  turret: {high: 'T01-turret-v1-1k.glb', mobile: 'T01-turret-v1-mobile-512.glb'},
  dhow: {high: 'H01-dhow-v1-1k.glb', mobile: 'H01-dhow-v1-mobile-512.glb'},
  house: {high: 'H02-harbor-house-v1-1k.glb', mobile: 'H02-harbor-house-v1-mobile-512.glb'},
  crane: {high: 'H03-crane-v1-1k.glb', mobile: 'H03-crane-v1-mobile-512.glb'},
  captain: {high: 'captain-v2-2k.glb', mobile: 'captain-v2-mobile-512.glb'}
});
/**
 * The file is 1 long, bow at -Z. One uniform scale: 14 long, 3.2 wide. Trim levels its painted waterline.
 * Its stern door is 0.054 high, which makes the ship about 36 m long and a 1.8 m person 0.7 units tall.
 */
export const VESSEL = Object.freeze({
  length: 14, trim: -.0198, waterline: .036, unitsPerMetre: .389,
  sea: Object.freeze({bow: -5.5, stern: 6.8, side: 1.4, rest: .08, spray: 5.4}),
  hull: Object.freeze({foam: [1.42, 5.5, 10, 5], wake: [2.45, 1.02], stern: 6.8, deck: 6.65}),
  framing: .8, // the hull is slimmer, so the camera comes nearer; the view ahead is the same
  berth: .62, // the old hull was wider; this slides the new one against the fenders while docking
  anchors: Object.freeze({captain_anchor: [0, .0815, .355], wake_stern: [0, .03, .49], spray_bow_L: [-.014, .046, -.385], spray_bow_R: [.014, .046, -.385],
    mooring_L: [-.092, .098, .468], mooring_R: [.092, .098, .468], mooring_bow_L: [-.052, .137, -.31], mooring_bow_R: [.052, .137, -.31]})
});
const WATER = -.46; // mean sea level in the ship group's own coordinates
/** Rotor centre x, z, the radius inside the duct, and direction. */
const ROTORS = [[.3219, -.2790, .118, 1], [-.3192, -.2766, .118, -1], [.3127, .2697, .113, -1], [-.3178, .2761, .108, 1]];
const DRONE_SIZE = 9, DRONE_EYE = [0, .048, .235];
/** Harbour coordinates, metres-ish like the quay: x, z, turn, size, height factor, tint. */
export const HARBOUR = Object.freeze({
  houses: [[13.4, -68.2, 0, 8.4, 1, '#fff4e2'], [22.2, -69.6, Math.PI / 2, 7.4, 1.16, '#f3d9b8'], [27.6, -71.8, 0, 5.6, 1.5, '#ffe9cf'],
    [58.4, -69.8, -Math.PI / 2, 7.2, 1.2, '#f0d2ae'], [66.1, -68.6, 0, 8, 1.02, '#fff0da'], [74.4, -71.2, Math.PI, 7, 1.36, '#f6dcc0'], [82, -69.4, 0, 7.2, .94, '#ffe6c8']],
  cranes: [[56.5, -43.6, 14, .2, .55], [80.5, -44.4, 11, 2.5, .4]],
  dhows: [[36.4, -13.5, .07, 13, '#ffffff'], [50.5, -31.4, 1.66, 11.2, '#ffe2bf'], [63, -14, -2.5, 12.2, '#e6f0ff']]
});

export function assetsRequested(place = globalThis.location) { const look = lookFor(place); return look === 'review' ? new URLSearchParams(place.search).get('assets') === 'new' : look === 'public'; }
const clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, x)), smooth = x => { x = clamp(x, 0, 1); return x * x * (3 - 2 * x); }, wrap = a => Math.atan2(Math.sin(a), Math.cos(a));

/**
 * Cuts a mesh along field(x, y, z) = 0 and gives the negative side `part`: pivot x, pivot z, turn, slide.
 * Edges are split on the cut, so the seam is clean and the texture does not shift.
 */
export function cutPart(THREE, geometry, field, part) {
  const names = ['position', 'normal', 'uv', 'aPart'], source = {}, count = geometry.attributes.position.count;
  for (const n of names) { const a = geometry.attributes[n]; if (a) source[n] = a; else if (n === 'aPart') source[n] = new THREE.BufferAttribute(new Float32Array(count * 4), 4); }
  const f = new Float32Array(count), p = source.position; for (let i = 0; i < count; i++) f[i] = field(p.getX(i), p.getY(i), p.getZ(i));
  const index = geometry.index ? geometry.index.array : Uint32Array.from({length: count}, (_, i) => i), keys = new Map(), out = {}, faces = []; for (const n in source) out[n] = [];
  let made = 0;
  const add = (a, b, t, side) => { // a point on edge a-b, owned by one side
    const key = t ? `${Math.min(a, b)}_${Math.max(a, b)}_${side}` : `${a}_${side}`; if (keys.has(key)) return keys.get(key);
    for (const n in source) { const s = source[n], size = s.itemSize; for (let k = 0; k < size; k++) { const x = s.getComponent(a, k), y = s.getComponent(b, k); out[n].push(n === 'aPart' && side ? part[k] : x + (y - x) * t); } }
    keys.set(key, made); return made++;
  };
  for (let i = 0; i < index.length; i += 3) {
    const v = [index[i], index[i + 1], index[i + 2]], inside = v.map(a => f[a] < 0), n = inside.filter(Boolean).length;
    if (n === 0 || n === 3) { for (const a of v) faces.push(add(a, a, 0, n ? 1 : 0)); continue; }
    const lone = inside.findIndex(s => s === (n === 1)), [a, b, c] = [v[lone], v[(lone + 1) % 3], v[(lone + 2) % 3]], s = n === 1 ? 1 : 0, o = 1 - s;
    const cross = (from, to, side) => { const [x, y] = from < to ? [from, to] : [to, from]; return add(x, y, clamp(f[x] / (f[x] - f[y]), 1e-5, 1 - 1e-5), side); };
    faces.push(add(a, a, 0, s), cross(a, b, s), cross(a, c, s), cross(a, b, o), add(b, b, 0, o), add(c, c, 0, o), cross(a, b, o), add(c, c, 0, o), cross(a, c, o));
  }
  const cut = new THREE.BufferGeometry(); for (const n in source) cut.setAttribute(n, new THREE.Float32BufferAttribute(out[n], source[n].itemSize)); cut.setIndex(faces); cut.computeBoundingBox(); cut.computeBoundingSphere(); return cut;
}
/** Middle of everything on the negative side of a field. */
function middle(THREE, geometry, field) { const box = new THREE.Box3(), v = new THREE.Vector3(), p = geometry.attributes.position; for (let i = 0; i < p.count; i++) if (field(v.fromBufferAttribute(p, i).x, v.y, v.z) < 0) box.expandByPoint(v); return box.getCenter(v); }

/** Turns the cut parts in the vertex stage. `perCopy`: every instance has its own angle and slide. */
function articulate(material, pose, perCopy) {
  const uniform = {value: pose};
  material.onBeforeCompile = shader => {
    shader.uniforms.uPose = uniform;
    const head = `attribute vec4 aPart; ${perCopy ? 'attribute vec2 aPose;' : 'uniform vec2 uPose;'}\n`, name = perCopy ? 'aPose' : 'uPose';
    shader.vertexShader = head + shader.vertexShader
      .replace('#include <beginnormal_vertex>', `#include <beginnormal_vertex>\n float turn = aPart.z * ${name}.x; mat2 turned = mat2(cos(turn), -sin(turn), sin(turn), cos(turn)); objectNormal.xz = turned * objectNormal.xz;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>\n transformed.z -= aPart.w * ${name}.y; transformed.xz = aPart.xy + turned * (transformed.xz - aPart.xy);`);
  };
  material.customProgramCacheKey = () => `parts-${perCopy}`; material.needsUpdate = true;
}

/** Null unless the cinematic coast is on and the models are wanted (public look, or asked for on localhost). */
export function installSceneAssets(THREE, {comparison, hero, requested = assetsRequested(), loader, renderer = null, quality = 'high', ...options}) {
  if (!comparison || !hero || !requested) return null;
  // Model choices and the review panel exist on localhost only; players get the vessel and PUBLIC_FIGURE.
  const review = lookFor() === 'review', place = globalThis.location, query = new URLSearchParams(review ? place?.search || '' : ''), sizes = ['now', '1', '2', '3', '3.4'];
  const state = {models: true, vessel: query.get('vessel') !== 'original', figure: review ? query.get('figure') !== 'original' : PUBLIC_FIGURE === 'v2', captain: sizes.includes(query.get('captain')) ? query.get('captain') : 'now'};
  const set = createSceneAssets(THREE, {hero, quality, ...options}); let cinematic = true, panel = null;
  const apply = () => { set.show(cinematic && state.models, state.vessel, state.captain, state.figure); panel?.paint(state); if (panel) panel.root.style.display = cinematic ? 'flex' : 'none'; };
  const choose = (name, value) => {
    if (!(name in state)) return; state[name] = value; apply(); if (!globalThis.history?.replaceState || !place) return;
    const now = new URLSearchParams(globalThis.location.search); if (state.vessel) now.delete('vessel'); else now.set('vessel', 'original'); if (state.figure) now.delete('figure'); else now.set('figure', 'original'); if (state.captain === 'now') now.delete('captain'); else now.set('captain', state.captain); globalThis.history.replaceState(null, '', `${place.pathname}?${now}`);
  };
  if (review && globalThis.document?.body?.append && query.get('panel') !== 'off') panel = createPanel(globalThis.document, [
    ['models', 'דגמים', [[false, 'קודמים'], [true, 'חדשים']]], ['vessel', 'ספינה', [[false, 'מקורית'], [true, 'סיור']]],
    ['figure', 'קפטן', [[false, 'מקורי'], [true, 'חדש']]], ['captain', 'גודל', [['now', 'נבחר'], ['1', 'ריאלי'], ['2', '×2'], ['3', '×3'], ['3.4', '×3.4']]]], choose, {id: 'asset-review', fold: 'דגמים', row: 1});
  if (review) globalThis.addEventListener?.('keydown', event => {
    if (event.repeat || event.ctrlKey || event.metaKey || event.altKey || event.target?.closest?.('input,textarea')) return;
    const key = event.key?.toLowerCase(); if (key === 'n') choose('models', !state.models); else if (key === 'b') choose('vessel', !state.vessel); else if (key === 'j') choose('figure', !state.figure); else if (key === 'm') choose('captain', sizes[(sizes.indexOf(state.captain) + 1) % sizes.length]);
  });
  const started = globalThis.performance?.now() ?? 0, tier = quality === 'mobile' ? 'mobile' : 'high';
  // One failed file never blocks the others, and a stuck one never blocks the game.
  const jobs = Object.entries(MODELS).map(([name, files]) => loader.loadAsync(`./models/${files[tier]}`).then(gltf => set.add(name, gltf.scene), error => { set.failed.push(name); console.warn(`Model "${name}" did not load; keeping the previous one.`, error); }));
  let timer; set.ready = Promise.race([Promise.all(jobs), new Promise(done => { timer = setTimeout(done, 25000); })]).then(() => {
    clearTimeout(timer); set.loadMs = (globalThis.performance?.now() ?? 0) - started; apply();
    // Upload now rather than when the harbour first comes into view.
    if (renderer) try { for (const t of set.textures) renderer.initTexture(t); set.warm(renderer); } catch (error) { console.warn('Models were not prepared in advance.', error); }
  });
  comparison.attach(value => { cinematic = value; apply(); });
  return Object.assign(set, {choose, state});
}

export function createSceneAssets(THREE, {hero, sea = null, scene, ship, captain, arms = null, camera = null, drones = [], zones = [], channelAt, harbor, mooring = null, dock, quality = 'high'}) {
  const high = quality !== 'mobile', root = new THREE.Group(), port = new THREE.Group(), textures = new Set(), owned = [], own = x => { owned.push(x); return x; }; root.name = 'Modelled assets'; port.name = 'Modelled harbour'; port.position.copy(harbor.position); root.add(port); scene.add(root);
  const models = {}, failed = [], place = new THREE.Object3D(), tilt = new THREE.Euler(), colour = new THREE.Color(), v = new THREE.Vector3(); let on = false, vesselOn = false, spin = 0, harbour = null, built = false, focus = null;
  const water = (x, z) => sea?.enabled ? sea.waterAt(x, z) : -.38;

  /** The one mesh of a file, with materials set for this scene. */
  function only(model) {
    let mesh = null; model.traverse(o => { if (o.isMesh && !mesh) mesh = o; }); if (!mesh) throw new Error('The model has no mesh.');
    mesh.updateWorldMatrix(true, false); const geometry = mesh.geometry.clone().applyMatrix4(mesh.matrixWorld), material = mesh.material; material.side = THREE.FrontSide; material.envMapIntensity = .75;
    for (const key of ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'aoMap', 'emissiveMap']) if (material[key]) { material[key].anisotropy = high ? 8 : 2; textures.add(material[key]); }
    own(material); return {geometry, material};
  }
  /** The low sun is ahead, so faces turned to the player are in shade. A little of their own colour keeps them readable. */
  const lift = (material, amount) => { material.emissive.set('#ffffff'); material.emissiveMap = material.map; material.emissiveIntensity = amount; };
  function copies(name, geometry, material, count, posed) {
    const mesh = new THREE.InstancedMesh(own(geometry), material, count); mesh.name = name; mesh.frustumCulled = false;
    if (posed) { const pose = new THREE.InstancedBufferAttribute(new Float32Array(count * 2), 2).setUsage(THREE.DynamicDrawUsage); geometry.setAttribute('aPose', pose); articulate(material, null, true); mesh.userData.pose = pose; }
    return mesh;
  }

  const make = {
    vessel(model) {
      const {geometry, material} = only(model), bar = (x, y) => .2835 - y, centre = middle(THREE, geometry, bar), group = new THREE.Group(), pose = new THREE.Vector2(); group.name = 'Patrol vessel'; group.visible = false;
      articulate(material, pose, false); material.envMapIntensity = .9;
      const mesh = new THREE.Mesh(own(cutPart(THREE, geometry, bar, [centre.x, centre.z, 1, 0])), material); mesh.name = 'patrol_hull'; mesh.castShadow = mesh.receiveShadow = true;
      mesh.scale.setScalar(VESSEL.length); mesh.rotation.x = VESSEL.trim; mesh.position.y = WATER - VESSEL.waterline * VESSEL.length; mesh.updateMatrix(); group.add(mesh); geometry.dispose();
      const anchors = {}; for (const [name, at] of Object.entries(VESSEL.anchors)) { const o = anchors[name] = new THREE.Object3D(); o.name = name; o.position.set(...at).applyMatrix4(mesh.matrix); group.add(o); }
      ship.add(group); const mount = createCaptainMount(THREE, {anchor: anchors.captain_anchor, captain, home: ship, unitsPerMetre: VESSEL.unitsPerMetre});
      // New lines from the real bollards; the pier's own bollards stay where they were.
      const lines = new THREE.Group(); lines.visible = false;
      if (dock) for (const [name, z] of [['mooring_R', -5], ['mooring_bow_R', -17]]) {
        const a = anchors[name].position, from = new THREE.Vector3(dock.x + VESSEL.berth + a.x, a.y + .08, dock.z + a.z), to = new THREE.Vector3(harbor.position.x + 14.7, 2.6, harbor.position.z + z), edge = from.clone().lerp(to, (harbor.position.x + 13.1 - from.x) / (to.x - from.x)); edge.y = 2.02; // over the pier's edge beam
        lines.add(new THREE.Mesh(own(new THREE.TubeGeometry(new THREE.CatmullRomCurve3([from, edge, to]), 14, .035, 6, false)), own(new THREE.MeshStandardMaterial({color: '#c9b892', roughness: .95}))));
      }
      root.add(lines); return {group, mesh, anchors, mount, lines, pose, scale: ship.scale.clone()};
    },
    captain(model) {
      if (!arms) throw new Error('No gestures to follow.'); const figure = createCaptainFigure(THREE, model, {holder: captain, arms, high}); for (const t of figure.textures) textures.add(t); owned.push(figure); return {mesh: figure.mesh, figure};
    },
    drone(model) {
      let {geometry, material} = only(model); const pose = new THREE.Vector2(); articulate(material, pose, false); material.envMapIntensity = 1.3; lift(material, .42);
      for (const [x, z, r, way] of ROTORS) { const cut = cutPart(THREE, geometry, (a, b, c) => Math.hypot(a - x, c - z) - r, [x, z, way, 0]); geometry.dispose(); geometry = cut; } own(geometry);
      const craft = drones.map(o => {
        const mesh = new THREE.Mesh(geometry, material); mesh.name = 'drone_model'; mesh.scale.setScalar(DRONE_SIZE); mesh.position.y = -.75; mesh.visible = false;
        // The lock light and the ×2 label carry information, so they stay.
        const old = o.g.children.filter(c => c !== o.light && !c.isSprite); o.g.add(mesh); return {o, mesh, old, eye: o.light.position.clone(), x: null, z: 0, bank: 0, nose: 0, yaw: 0};
      });
      return {craft, pose};
    },
    turret(model) {
      let {geometry, material} = only(model); const pivot = [0, -.082];
      const head = cutPart(THREE, geometry, (x, y) => .166 - y, [...pivot, 1, 0]), whole = cutPart(THREE, head, (x, y, z) => Math.max(.146 - z, .286 - y), [...pivot, 1, 1]); geometry.dispose(); head.dispose();
      const mesh = copies('turrets', whole, material, zones.length, true); root.add(mesh);
      const guns = zones.map((zone, i) => { const ch = channelAt(zone.z); return {i, zone, x: ch.center + zone.side * (ch.halfWidth + 17), z: zone.z, face: -zone.side * Math.PI / 2, aim: 0, kick: 0, last: -1}; });
      // A poured footing with a ring of sandbags, so the gun stands on something.
      const footing = hero.footing(), base = new THREE.InstancedMesh(own(footing), hero.solid, zones.length); base.name = 'Turret footings';
      for (const g of guns) { place.position.set(g.x, 4, g.z); place.rotation.set(0, g.face, 0); place.scale.setScalar(1); place.updateMatrix(); base.setMatrixAt(g.i, place.matrix); } base.computeBoundingSphere(); root.add(base);
      return {mesh, guns, base};
    },
    dhow(model) {
      const {geometry, material} = only(model), mesh = copies('dhows', geometry, material, HARBOUR.dhows.length); port.add(mesh);
      HARBOUR.dhows.forEach((d, i) => mesh.setColorAt(i, colour.set(d[4])));
      // A soft dark patch under each boat ties it to the water.
      const size = 32, data = new Uint8Array(size * size * 4); for (let i = 0; i < size * size; i++) data[i * 4 + 3] = 150 * Math.pow(Math.max(0, 1 - Math.hypot(i % size - 15.5, Math.floor(i / size) - 15.5) / 15.5), 1.3);
      const blot = own(new THREE.DataTexture(data, size, size)); blot.magFilter = THREE.LinearFilter; blot.needsUpdate = true;
      const shade = new THREE.InstancedMesh(own(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2)), own(new THREE.MeshBasicMaterial({map: blot, color: '#03141a', transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -8})), HARBOUR.dhows.length); shade.name = 'Dhow shade'; shade.frustumCulled = false; port.add(shade);
      return {mesh, shade, boats: HARBOUR.dhows.map(([x, z, ry, size], i) => ({x, z, ry, size, phase: i * 2.1, y: 0, pitch: 0, roll: 0}))};
    },
    house(model) {
      const {geometry, material} = only(model), mesh = copies('houses', geometry, material, HARBOUR.houses.length); mesh.frustumCulled = true; port.add(mesh);
      HARBOUR.houses.forEach(([x, z, ry, size, tall, tint], i) => { place.position.set(x, 1.85, z); place.rotation.set(0, ry, 0); place.scale.set(size, size * tall, size); place.updateMatrix(); mesh.setMatrixAt(i, place.matrix); mesh.setColorAt(i, colour.set(tint)); }); mesh.computeBoundingSphere(); return {mesh};
    },
    crane(model) {
      const {geometry, material} = only(model), whole = cutPart(THREE, geometry, (x, y) => .143 - y, [-.233, 0, 1, 0]); geometry.dispose();
      const mesh = copies('cranes', whole, material, HARBOUR.cranes.length, true); port.add(mesh);
      HARBOUR.cranes.forEach(([x, z, size], i) => { place.position.set(x + .233 * size, 1.9, z); place.rotation.set(0, 0, 0); place.scale.setScalar(size); place.updateMatrix(); mesh.setMatrixAt(i, place.matrix); }); return {mesh};
    }
  };

  function add(name, model) { try { models[name] = make[name](model); } catch (error) { failed.push(name); console.warn(`Model "${name}" could not be used; keeping the previous one.`, error); } }

  /** Swaps only what actually loaded; everything else keeps its previous look. */
  function show(value, vessel = true, size = 'now', figure = true) {
    on = !!value; root.visible = on;
    const using = {houses: !!models.house, crane: !!models.crane, dhows: !!models.dhow};
    if (on && !built && Object.values(using).some(Boolean)) { built = true; harbour = hero.makeHarbour({without: using, solids: solids(using)}); }
    hero.setHarbour(on ? harbour : null); hero.battery.visible = !(on && models.turret);
    for (const c of models.drone?.craft || []) { c.mesh.visible = on; for (const o of c.old) o.visible = !on; if (!on) c.o.light.position.copy(c.eye); }
    vesselOn = on && vessel && !!models.vessel;
    if (models.vessel) {
      const r = models.vessel; r.group.visible = vesselOn; r.lines.visible = false; r.mount.wear(vesselOn && figure && models.captain?.figure || null); r.mount.use(vesselOn, size); ship.scale.copy(r.scale); if (vesselOn) ship.scale.setScalar(1);
      for (const o of ship.children) if (o !== r.group && o !== captain) o.visible = !vesselOn;
      if (mooring) for (const line of mooring.children) line.visible = !vesselOn;
    }
    hero.setHull(vesselOn ? VESSEL.hull : null); sea?.setHull(vesselOn ? VESSEL.sea : null);
  }
  /** Boxes that throw the baked shadows and contact darkening on the quay. */
  function solids(using) {
    const list = []; if (using.houses) for (const [x, z, , s, tall] of HARBOUR.houses) list.push([x - s * .46, 1.9, z - s * .46, x + s * .46, 1.9 + s * tall * .9, z + s * .46]);
    if (using.crane) for (const [x, z, s, rest] of HARBOUR.cranes) { const c = Math.cos(rest), n = -Math.sin(rest); list.push([x - s * .26, 1.9, z - s * .26, x + s * .26, 1.9 + s * .08, z + s * .26], [x - s * .2, 1.9 + s * .17, z - s * .2, x + s * .2, 1.9 + s * .42, z + s * .2]); for (let k = 1; k < 7; k++) { const d = s * (.14 + k * .085), y = 1.9 + s * (.3 + k * .062); list.push([x + c * d - .6, y - .4, z + n * d - .6, x + c * d + .6, y + .4, z + n * d + .6]); } }
    return list;
  }

  function update(dt, time, run, state) {
    if (!on) return;
    spin = (spin + dt) % 1000; const seen = focus || run; // what the camera is near
    if (vesselOn) {
      const r = models.vessel; for (const o of ship.children) if (o !== r.group && o !== captain) o.visible = false; // the game may add its own model late
      r.pose.x = (spin * 2.1) % 6.28318;  tilt.setFromQuaternion(ship.quaternion, 'YXZ'); r.mount.update(dt, run, state, {tilt, impact: sea?.enabled && sea.uniforms?.uImpact?.value || 0});
      const aside = VESSEL.berth * smooth(state === 'won' ? 1 : state === 'docking' ? run.dockProgress || 0 : 0); ship.position.x += aside; hero.uniforms.uShip.value.x = run.x + aside;
      hero.uniforms.uFloat.value.set(ship.position.y + WATER, Math.sin(tilt.x), Math.sin(tilt.z)); r.lines.visible = state === 'won';
    } else if (models.vessel) models.vessel.lines.visible = false;
    if (models.drone) {
      models.drone.pose.x = (spin * 24) % 6.28318;
      for (const c of models.drone.craft) {
        const g = c.o.g; if (!g.visible) { c.x = null; continue; } const ease = 1 - Math.exp(-dt * 3.5);
        if (c.x !== null && dt > 0) { c.bank += (clamp((c.x - g.position.x) / dt * .03, -.3, .3) - c.bank) * ease; c.nose += (clamp((g.position.z - c.z) / dt * .02, -.15, .15) - c.nose) * ease; } c.x = g.position.x; c.z = g.position.z;
        c.yaw += (clamp(wrap(Math.atan2(run.x - g.position.x, run.z - g.position.z)), -.7, .7) - c.yaw) * ease; c.mesh.rotation.set(.3 + c.nose, c.yaw, c.bank, 'YXZ'); c.o.light.position.set(...DRONE_EYE).multiplyScalar(DRONE_SIZE).applyEuler(c.mesh.rotation).add(c.mesh.position);
      }
    }
    if (models.turret) {
      const {mesh, guns} = models.turret, pose = mesh.userData.pose; let n = 0;
      for (const g of guns) g.target = run;
      // The second missile of a pair comes from the far bank, where there is no gun.
      for (const m of run.missiles) { const g = guns.find(o => Math.hypot(o.x - m.fromX, o.z - m.fromZ) < 6); if (!g || m.resolved) continue; g.target = m; if (m.id > g.last && run.time - m.start > .7) { g.last = m.id; g.kick = 1; } }
      if (!run.missiles.length && run.time < 1) for (const g of guns) g.last = -1;
      for (const g of guns) {
        const away = Math.hypot(run.x - g.x, run.z - g.z), want = away < 210 ? clamp(wrap(Math.atan2(g.target.x - g.x, g.target.z - g.z) - g.face), -1.35, 1.35) : Math.sin(time * .22 + g.i * 1.7) * .55; g.aim += (want - g.aim) * (1 - Math.exp(-dt * 1.8)); g.kick *= Math.exp(-dt * 3.4);
        if (g.z - seen.z > 90 || seen.z - g.z > 900) continue; // behind the camera, or lost in the haze
        place.position.set(g.x, 4.42, g.z); place.rotation.set(0, g.face, 0); place.scale.setScalar(8.6); place.updateMatrix(); mesh.setMatrixAt(n, place.matrix); pose.setXY(n++, g.aim, g.kick * .11);
      }
      mesh.count = n; mesh.visible = n > 0; mesh.instanceMatrix.needsUpdate = pose.needsUpdate = true;
    }
    const near = seen.z < harbor.position.z + 900; port.visible = near; if (!near) return;
    if (models.crane) { const pose = models.crane.mesh.userData.pose; HARBOUR.cranes.forEach((c, i) => pose.setXY(i, c[3] + c[4] * Math.sin(time * .07 + i * 2.4), 0)); pose.needsUpdate = true; }
    if (models.dhow) {
      const {mesh, shade, boats} = models.dhow, ox = port.position.x, oz = port.position.z, ease = 1 - Math.exp(-dt * 2.6);
      boats.forEach((b, i) => {
        const s = Math.sin(b.ry), c = Math.cos(b.ry), at = (right, fore) => water(ox + b.x + c * right + s * fore, oz + b.z - s * right + c * fore), L = b.size * .36, W = b.size * .13, bow = at(0, L), aft = at(0, -L), port_ = at(-W, 0), star = at(W, 0);
        b.y += ((bow + aft + port_ + star) / 4 - b.y) * ease; b.pitch += (Math.atan2(aft - bow, 2 * L) + Math.sin(time * .62 + b.phase) * .014 - b.pitch) * ease; b.roll += (Math.atan2(star - port_, 2 * W) * .7 + Math.sin(time * .81 + b.phase * 1.7) * .032 - b.roll) * ease;
        place.rotation.set(b.pitch, b.ry + Math.sin(time * .13 + b.phase) * .03, b.roll, 'YXZ'); place.position.set(b.x, b.y - b.size * .098, b.z); place.scale.setScalar(b.size); place.updateMatrix(); mesh.setMatrixAt(i, place.matrix);
        place.rotation.set(0, b.ry, 0); place.position.set(b.x, b.y + .07, b.z); place.scale.set(b.size * .62, 1, b.size * 1.22); place.updateMatrix(); shade.setMatrixAt(i, place.matrix);
      }); mesh.instanceMatrix.needsUpdate = shade.instanceMatrix.needsUpdate = true; place.rotation.order = 'XYZ';
    }
  }
  /** Compiles the materials while the start button is still waiting. */
  function warm(renderer) { const was = [root.visible, port.visible]; root.visible = port.visible = true; if (camera) renderer.compile(scene, camera); [root.visible, port.visible] = was; }
  return {root, port, models, failed, textures, loadMs: 0, add, show, update, warm, /** The introduction looks at places far from the ship. */ lookFrom(value) { focus = value; }, get enabled() { return on; }, get vessel() { return vesselOn; }, get framing() { return vesselOn ? VESSEL.framing : 1; }, get captain() { return models.vessel?.mount; }, get anchors() { return models.vessel?.anchors; },
    stats() { const t = {}; for (const [k, r] of Object.entries(models)) { const m = r.mesh || r.craft?.[0]?.mesh; if (m) t[k] = (m.geometry.index?.count ?? m.geometry.attributes.position.count) / 3; } return t; },
    dispose() { show(false); scene.remove(root); if (models.vessel) ship.remove(models.vessel.group); for (const c of models.drone?.craft || []) c.o.g.remove(c.mesh); for (const t of textures) t.dispose(); for (const x of owned) x.dispose(); }};
}
