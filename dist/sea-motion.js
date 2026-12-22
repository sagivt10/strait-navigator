/**
 * Dynamic sea. Part of the public look; on localhost ?coast=cinematic&sea=dynamic.
 *
 * Draws the waves of sea-state.js, lets the hull ride them with weight and
 * damping, throws spray when the bow lands, keeps every warning mark lying on
 * the water, and offers strength and camera choices for review.
 *
 * Cosmetic only. It reads the run and never writes to it, so steering, speed,
 * collisions, scoring and replays are the same at every strength. Everything is
 * handed back when it is switched off (key V, or C for the original game).
 */
import {seaFragment, wakeFragment, wakeVertex} from './hero-scene.js';
import {STRENGTHS, exposure, sampleSea, seaGLSL, seaPhases} from './sea-state.js';
import {lookFor} from './presentation.js';

export const CAMERA_SHARES = Object.freeze([.15, .25, .35]);
/** Waterline length and beam of the original hull, and where its bow throws spray. setHull() takes another vessel's. */
export const HULL = Object.freeze({bow: -6.2, stern: 5.2, side: 2.2, rest: .08, spray: 6});
export function seaRequested(place = globalThis.location) { const look = lookFor(place); return look === 'review' ? new URLSearchParams(place.search).get('sea') === 'dynamic' : look === 'public'; }

const clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, x));
/** Bends towards a limit instead of hitting it. */
const soft = (x, limit) => limit * Math.tanh(x / limit);
function randomStream(seed) {
  let s = seed >>> 0;
  return () => { s = (s + 0x6D2B79F5) >>> 0; let t = Math.imul(s ^ (s >>> 15), s | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

/** Finer than the original near the ship and out to the next crests, then stretching to the horizon. */
function createSurface(THREE, segments) {
  const size = segments + 1, at = new Float32Array(size * size * 3), index = new Uint16Array(segments * segments * 6);
  const coord = i => { const u = i / segments * 2 - 1, a = Math.abs(u); return Math.sign(u) * (110 * a + 1990 * Math.pow(a, 6)); };
  for (let z = 0, k = 0; z < size; z++) for (let x = 0; x < size; x++, k += 3) { at[k] = coord(x); at[k + 2] = coord(z); }
  for (let z = 0, k = 0; z < segments; z++) for (let x = 0; x < segments; x++) { const a = z * size + x, c = a + size; index[k++] = a; index[k++] = c; index[k++] = a + 1; index[k++] = a + 1; index[k++] = c; index[k++] = c + 1; }
  const geometry = new THREE.BufferGeometry(); geometry.setAttribute('position', new THREE.BufferAttribute(at, 3)); geometry.setIndex(new THREE.BufferAttribute(index, 1)); geometry.computeBoundingSphere();
  return geometry;
}

// ---- Spray ---------------------------------------------------------------------
function createSpray(THREE, capacity, sun) {
  const place = new Float32Array(capacity * 3), look = new Float32Array(capacity * 4), drops = Array.from({length: capacity}, () => ({life: 0, age: 1, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, size: 0, grow: 0, drag: 0, fall: 0, mist: 0}));
  const geometry = new THREE.BufferGeometry(), placeAttribute = new THREE.BufferAttribute(place, 3).setUsage(THREE.DynamicDrawUsage), lookAttribute = new THREE.BufferAttribute(look, 4).setUsage(THREE.DynamicDrawUsage);
  geometry.setAttribute('position', placeAttribute); geometry.setAttribute('aLook', lookAttribute);
  const material = new THREE.ShaderMaterial({name: 'Bow spray', transparent: true, depthWrite: false, uniforms: {uScale: {value: 900}, uSun: {value: sun}},
    vertexShader: /* glsl */`
      attribute vec4 aLook; // size, opacity, mist, seed
      uniform float uScale; varying vec3 vLook; varying float vGlow; uniform vec3 uSun;
      void main() {
        vec4 eye = modelViewMatrix * vec4(position, 1.0); gl_Position = projectionMatrix * eye;
        gl_PointSize = aLook.y > .004 ? clamp(aLook.x * uScale / max(-eye.z, 1.0), 1.5, 260.0) : 0.0; vLook = aLook.yzw;
        vGlow = pow(max(dot(normalize(position - cameraPosition), uSun), 0.0), 3.0);
      }`,
    fragmentShader: /* glsl */`
      varying vec3 vLook; varying float vGlow;
      float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
      float noise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y); }
      void main() {
        vec2 p = gl_PointCoord * 2.0 - 1.0; float r = length(p); if (r > 1.0) discard;
        // Each bead sprite is a handful of separate drops; veils are torn sheets that thin out as they spread.
        float turn = vLook.z * 40.0; vec2 cell = mat2(cos(turn), sin(turn), -sin(turn), cos(turn)) * p * 3.2 + vLook.z * 17.0, id = floor(cell), seat = .28 + .44 * vec2(hash(id + 3.1), hash(id + 7.7));
        float drops = (1.0 - smoothstep(.04, .07 + .22 * hash(id + 1.3), length(fract(cell) - seat))) * step(.30, hash(id + 5.9));
        float grain = noise(p * 3.1 + vLook.z * 41.0) * .62 + noise(p * 8.0 - vLook.z * 23.0) * .38, body = 1.0 - smoothstep(0.0, 1.0, r);
        float alpha = vLook.x * mix(drops * smoothstep(0.0, .25, body), smoothstep(.22, .75, body * .72 + grain * .62 - .12) * body * 1.35, vLook.y);
        if (alpha < .01) discard;
        gl_FragColor = vec4(mix(vec3(1.02,1.08,1.08), vec3(1.45,1.34,1.16), .35 + .65 * vGlow) * (.86 + .26 * grain), min(alpha, .94));
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`});
  const points = new THREE.Points(geometry, material); points.name = 'Bow spray'; points.frustumCulled = false; points.renderOrder = 3; points.visible = false;
  let cursor = 0, live = 0;
  return {points, material, get live() { return live; },
    emit(values) { const d = drops[cursor]; cursor = (cursor + 1) % capacity; Object.assign(d, {age: 0}, values); d.seed = cursor / capacity; },
    clear() { for (const d of drops) d.life = 0; points.visible = false; },
    update(dt, surface) {
      live = 0;
      drops.forEach((d, i) => {
        d.age += dt; const on = d.life > 0 && d.age < d.life;
        if (on) {
          const hold = Math.exp(-d.drag * dt); d.vx *= hold; d.vz *= hold; d.vy = d.vy * hold - d.fall * dt; d.x += d.vx * dt; d.y += d.vy * dt; d.z += d.vz * dt; d.size += d.grow * dt;
          const above = d.y - surface(d.x, d.z); if (d.vy < 0 && above < -.1) d.life = 0; else live++;
          d.thin = d.mist ? clamp(above / (d.size * .42), 0, 1) : 1; // no hard edge where a veil meets the sea
        }
        const t = d.age / (d.life || 1), k = i * 4; place[i * 3] = d.x; place[i * 3 + 1] = d.y; place[i * 3 + 2] = d.z;
        look[k] = d.size; look[k + 1] = on && d.life > 0 ? d.alpha * d.thin * Math.min(1, t * 12) * Math.pow(1 - t, 1.3) : 0; look[k + 2] = d.mist; look[k + 3] = d.seed || 0;
      });
      points.visible = live > 0; placeAttribute.needsUpdate = lookAttribute.needsUpdate = true;
    },
    dispose() { geometry.dispose(); material.dispose(); }};
}

// ---- Marks that must lie on the water ------------------------------------------
/** Bends flat warning discs and rings over the waves. Their size and place never change. */
function createFloaters(THREE, uniforms) {
  const known = new Map(), glsl = seaGLSL(), ride = {value: 0};
  function adopt(mesh) {
    const {material, geometry} = mesh, kind = geometry.type, q = geometry.parameters || {}; let bent = null;
    // A disc drawn as a single fan would cut through the crests.
    if (kind === 'CircleGeometry') bent = new THREE.RingGeometry(0, q.radius, 64, 10); else if (kind === 'PlaneGeometry') bent = new THREE.PlaneGeometry(q.width, q.height, 24, 1);
    const before = material.onBeforeCompile, key = material.customProgramCacheKey;
    material.onBeforeCompile = shader => {
      Object.assign(shader.uniforms, uniforms, {uRide: ride});
      shader.vertexShader = `${glsl}\nuniform float uRide; uniform float uDeck; uniform vec4 uShip; varying vec2 vFromShip;\n${shader.vertexShader}`.replace('#include <project_vertex>', `
        vec4 afloat = modelMatrix * vec4(transformed, 1.0); afloat.y += uRide * (oceanWave(afloat.xz).x * .7 + .3 * uPower * seaExposure(afloat.z)); // flatter than the water, so a far edge is not foreshortened to nothing
        vec2 apart = afloat.xz - uShip.xy; vFromShip = vec2(dot(apart, vec2(cos(uShip.z), -sin(uShip.z))), dot(apart, vec2(sin(uShip.z), cos(uShip.z))));
        // Beside a low deck the mark lies right on the water, or it would be drawn over the planking.
        float hug = uRide * step(.01, uDeck) * (1.0 - smoothstep(13.0, 24.0, length(apart))); afloat.y = mix(afloat.y, uWaterLevel + oceanWave(afloat.xz).x + .10, hug);
        vec4 mvPosition = viewMatrix * afloat; gl_Position = projectionMatrix * mvPosition;
        // A crest must never hide a warning: pull its depth forward, but never in front of the ship.
        float reach = length(mvPosition.xyz), ease = uRide * clamp(reach - distance(cameraPosition, vec3(uShip.x, 0.0, uShip.y)) - 9.0, 0.0, 24.0) + hug * .45;
        vec4 ahead = projectionMatrix * vec4(mvPosition.xyz * (1.0 - ease / reach), 1.0); gl_Position.z = ahead.z / ahead.w * gl_Position.w;`);
      // A mark lies on the sea, not across a low deck. uDeck is zero for the original, taller hull.
      shader.fragmentShader = `uniform float uDeck; uniform vec4 uHull; varying vec2 vFromShip;\n${shader.fragmentShader}`.replace('#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>
        if (uDeck > 0.0 && vFromShip.y > -uHull.y && vFromShip.y < uDeck + .2 && abs(vFromShip.x) < uHull.x * sqrt(clamp((vFromShip.y + uHull.y) / uHull.z, 0.0, 1.0))) discard;`);
    };
    material.customProgramCacheKey = () => 'afloat'; material.needsUpdate = true;
    known.set(mesh, {geometry, bent, material, before, key});
  }
  return {ride,
    add(mesh) { if (!known.has(mesh)) { adopt(mesh); if (ride.value) this.bend(mesh, true); } },
    bend(mesh, on) { const k = known.get(mesh); if (k.bent) mesh.geometry = on ? k.bent : k.geometry; },
    show(on) { ride.value = on ? 1 : 0; for (const mesh of known.keys()) this.bend(mesh, on); },
    /** Missiles come and go; forget the ones whose models were removed. */
    prune() { for (const [mesh, k] of known) if (!mesh.parent) { k.bent?.dispose(); k.geometry.dispose(); known.delete(mesh); } },
    release() { this.show(false); for (const [, k] of known) { k.bent?.dispose(); k.material.onBeforeCompile = k.before; k.material.customProgramCacheKey = k.key; k.material.needsUpdate = true; } known.clear(); }};
}

// ---- Review panel ----------------------------------------------------------------
export function createPanel(document, choices, choose, {id = 'sea-review', fold: label = 'גלים', row = 0} = {}) {
  const root = document.createElement('div'); root.dir = 'rtl'; root.id = id;
  root.style.cssText = `position:fixed;z-index:40;left:50%;top:${10 + row * 46}px;transform:translateX(-50%);display:flex;flex-wrap:wrap;justify-content:center;gap:5px 14px;max-width:min(94vw,680px);padding:7px 11px;border-radius:9px;background:#071f2bcc;color:#e6eee6;font:12px/1.2 system-ui`;
  const buttons = [];
  for (const [name, title, options] of choices) {
    const group = document.createElement('span'); group.style.cssText = 'display:flex;align-items:center;gap:4px'; group.append(title);
    for (const [value, label] of options) {
      const b = document.createElement('button'); b.type = 'button'; b.textContent = label; b.style.cssText = 'all:unset;cursor:pointer;padding:5px 8px;border-radius:6px';
      // Never keep keyboard focus: Space and the arrows belong to the game.
      b.addEventListener('pointerdown', event => event.preventDefault()); b.addEventListener('click', () => { b.blur(); choose(name, value); });
      buttons.push([b, name, value]); group.append(b);
    }
    root.append(group);
  }
  // On a phone the panel would cover the instruments, so it starts folded, below them.
  if ((globalThis.innerWidth || 1280) < 700) {
    const fold = document.createElement('button'), groups = [...root.children]; fold.type = 'button'; fold.style.cssText = 'all:unset;cursor:pointer;padding:3px 6px'; let open = false;
    const set = () => { for (const g of groups) g.hidden = !open, g.style.display = open ? 'flex' : 'none'; fold.textContent = open ? 'סגירה' : label; fold.setAttribute('aria-expanded', String(open)); };
    fold.addEventListener('click', () => { open = !open; fold.blur(); set(); }); root.prepend(fold); root.style.top = `${196 + row * 34}px`; root.style.left = '10px'; root.style.transform = 'none'; root.style.flexDirection = 'column'; set();
  }
  document.body.append(root);
  return {root, paint(state) { for (const [b, name, value] of buttons) { const on = state[name] === value; b.style.background = on ? '#c8ee9b' : '#ffffff1c'; b.style.color = on ? '#10262e' : '#e6eee6'; b.setAttribute('aria-pressed', String(on)); } }, remove() { root.remove(); }};
}

// ---- Install ---------------------------------------------------------------------
/** Null unless the cinematic coast is on and the dynamic sea is wanted (public look, or asked for on localhost). */
export function installSeaMotion(THREE, {comparison, hero, requested = seaRequested(), ...options}) {
  if (!comparison || !hero || !requested) return null;
  // Wave strength, camera share and the review panel can be chosen on localhost only; players get the defaults.
  const review = lookFor() === 'review', sea = createSeaMotion(THREE, {hero, ...options}), place = globalThis.location, query = new URLSearchParams(review ? place?.search || '' : '');
  const state = {sea: true, waves: Object.hasOwn(STRENGTHS, query.get('waves')) ? query.get('waves') : 'standard', camera: CAMERA_SHARES.includes(Number(query.get('camera')) / 100) ? Number(query.get('camera')) : 25, calm: query.get('motion') === 'reduced'};
  let cinematic = true, panel = null;
  const apply = () => {
    sea.setEnabled(cinematic && state.sea); sea.setStrength(STRENGTHS[state.waves]); sea.setCamera(state.camera / 100); sea.setReduced(state.calm); panel?.paint(state); if (panel) panel.root.style.display = cinematic ? 'flex' : 'none';
  };
  const choose = (name, value) => {
    if (!(name in state)) return; state[name] = value; apply();
    if (!globalThis.history?.replaceState || !place) return;
    query.set('waves', state.waves); query.set('camera', state.camera); if (state.calm) query.set('motion', 'reduced'); else query.delete('motion'); globalThis.history.replaceState(null, '', `${place.pathname}?${query}`);
  };
  if (review && globalThis.document?.body?.append && query.get('panel') !== 'off') panel = createPanel(globalThis.document, [
    ['sea', 'ים', [[false, 'קיים'], [true, 'חדש']]], ['waves', 'עוצמה', [['calm', 'Calm'], ['standard', 'Standard'], ['rough', 'Rough']]],
    ['camera', 'מצלמה', CAMERA_SHARES.map(s => [Math.round(s * 100), `${Math.round(s * 100)}%`])], ['calm', 'תנועה', [[false, 'רגילה'], [true, 'מופחתת']]]], choose);
  if (review) globalThis.addEventListener?.('keydown', event => {
    if (event.repeat || event.ctrlKey || event.metaKey || event.altKey || event.target?.closest?.('input,textarea')) return;
    const key = event.key?.toLowerCase(), names = Object.keys(STRENGTHS);
    if (key === 'v') choose('sea', !state.sea); else if (names[key - 1]) choose('waves', names[key - 1]);
    else if (key === 'k') choose('camera', Math.round(100 * CAMERA_SHARES[(CAMERA_SHARES.indexOf(state.camera / 100) + 1) % CAMERA_SHARES.length]));
  });
  comparison.attach(value => { cinematic = value; apply(); });
  return Object.assign(sea, {choose, state});
}

export function createSeaMotion(THREE, {hero, scene, ocean, ship, camera, buoys = [], drones = [], missiles = new Map(), effects = null, support = null, shield = null, quality = 'high', viewHeight = () => 900, reducedMotion = globalThis.matchMedia?.('(prefers-reduced-motion: reduce)')}) {
  const high = quality !== 'mobile', phases = {value: new Float32Array(seaPhases(0).length)}, power = {value: 0}, impact = {value: 0};
  const uniforms = Object.assign({}, hero.uniforms, {uPhase: phases, uPower: power, uImpact: impact}), waves = seaGLSL();
  const before = {geometry: ocean.mesh.geometry, wake: hero.wake.material}, surface = createSurface(THREE, high ? 224 : 144);
  const seaMaterial = new THREE.ShaderMaterial({name: 'Dynamic sea', uniforms, vertexShader: waves + ocean.material.vertexShader.slice(ocean.material.vertexShader.indexOf('varying')), fragmentShader: seaFragment(waves)});
  hero.seaMaterials?.push(seaMaterial);
  const wakeMaterial = hero.wake.material.clone(); Object.assign(wakeMaterial, {name: 'Dynamic wake', uniforms, vertexShader: wakeVertex(waves, true), fragmentShader: wakeFragment(true)});
  const spray = createSpray(THREE, high ? 900 : 220, ocean.sunDirection), floaters = createFloaters(THREE, uniforms), random = randomStream(5501); scene.add(spray.points);
  const at = {}, hull = {y: 0, vy: 0, pitch: 0, vp: 0, roll: 0, vr: 0, speed: 0}, euler = new THREE.Euler(0, 0, 0, 'YXZ');
  let form = HULL, enabled = false, target = 1, strength = 1, share = .25, forced = false, seaTime = 0, idle = 0, lastRun = -1, lift = 0, held = 0, heldY = 0, gapBefore = 0, rest = 0, churn = 0, landings = 0, fresh = true, peak = 0, x0 = 0, z0 = 0;
  const shell = shield?.getObjectByName('shield-active-shell');
  const reduced = () => forced || !!reducedMotion?.matches, height = (x, z) => sampleSea(x, z, seaTime, strength, 0, at).height;

  function burst(size, run, bowY, calm) {
    const fx = -Math.sin(run.heading), fz = -Math.cos(run.heading), rx = -fz, rz = fx, n = Math.round((high ? 260 : 64) * (.35 + .65 * size) * (calm ? .5 : 1));
    for (let i = 0; i < n; i++) {
      // Thrown up and out along both shoulders of the bow, then left behind as the ship runs on.
      const side = i % 2 ? 1 : -1, back = Math.pow(random(), 1.5) * 5.4, flare = .5 + back * .4, veil = i % 3 === 0 ? 1 : 0, push = Math.sqrt(random()), power = .50 + .58 * size, out = (2.2 + push * 6.8) * power, up = (3.0 + random() * 8.8 * (1.1 - back * .12)) * power, keep = run.speed * (.50 + random() * .34);
      const x = run.x + fx * (form.spray - back) + rx * side * flare, z = run.z + fz * (form.spray - back) + rz * side * flare;
      spray.emit({x, z, y: bowY + random() * .4, vx: rx * side * out + fx * keep, vz: rz * side * out + fz * keep, vy: up * (veil ? .72 : 1), life: veil ? .85 + random() * .75 : .6 + random() * .8, size: veil ? .55 + random() * .9 : .55 + random() * .75, grow: veil ? 2.9 : 1.1, drag: veil ? 1.1 : .35, fall: veil ? 7 : 9.5, mist: veil, alpha: veil ? .50 * (.55 + .45 * size) : .9});
    }
  }
  /** Thin sheet curling off the bow while it is pressed into a wave. */
  function ribbon(dt, run, bowY, press, calm) {
    rest += dt * press * (high ? 120 : 30) * (calm ? .5 : 1);
    while (rest > 1) {
      rest--; const side = random() < .5 ? 1 : -1, fx = -Math.sin(run.heading), fz = -Math.cos(run.heading), rx = -fz, rz = fx, back = random() * 3.2, veil = random() < .22 ? 1 : 0, out = 1.6 + random() * 2.8;
      spray.emit({x: run.x + fx * (form.spray - .1 - back) + rx * side * (.5 + back * .42), z: run.z + fz * (form.spray - .1 - back) + rz * side * (.5 + back * .42), y: bowY + .1, vx: rx * side * out + fx * run.speed * .7, vz: rz * side * out + fz * run.speed * .7, vy: 1 + random() * 2.6 * press, life: .35 + random() * .4, size: veil ? .5 + random() * .5 : .35 + random() * .4, grow: veil ? 1.6 : .7, drag: .6, fall: 9, mist: veil, alpha: veil ? .42 : .8});
    }
  }

  function settle(run, calm) { // place the hull on the water with no history
    const p = pose(run, calm); Object.assign(hull, {y: p.y, vy: 0, pitch: p.pitch, vp: 0, roll: p.roll, vr: 0, speed: run.speed}); gapBefore = 0; lift = 0; churn = 0; impact.value = 0; spray.clear(); fresh = false;
  }
  /** Where the water would put a weightless hull: averaged over its length and beam. */
  function pose(run, calm) {
    const s = Math.sin(run.heading), c = Math.cos(run.heading), on = (right, aft) => height(run.x + c * right + s * aft, run.z - s * right + c * aft);
    const bow = on(0, form.bow), fore = on(0, form.bow * .5), mid = on(0, 0), aft = on(0, form.stern * .55), stern = on(0, form.stern), port = on(-form.side, 0), starboard = on(form.side, 0), ease = calm ? .5 : 1;
    const pitch = Math.atan2(.6 * (bow - stern) / (form.stern - form.bow) + .4 * (fore - aft) / (form.stern * .55 - form.bow * .5), 1), roll = Math.atan2(starboard - port, 2 * form.side);
    return {y: .16 * bow + .22 * fore + .24 * mid + .22 * aft + .16 * stern, pitch: pitch * 1.06 * ease, roll: roll * .8 * ease, bow};
  }

  function update(dt, run, state) {
    releaseCamera();
    if (!enabled) return;
    const sailing = state === 'playing' || state === 'docking', calm = reduced();
    // Voyage time drives the waves, exactly what a replay could reproduce. Outside a voyage the sea just keeps moving.
    if (run.time !== lastRun) idle = 0; else if (!sailing && state !== 'paused') idle += dt;
    if (run.time < lastRun || Math.hypot(run.x - x0, run.z - z0) > 40) fresh = true; lastRun = run.time; x0 = run.x; z0 = run.z; seaTime = run.time + idle;
    strength += (target - strength) * (1 - Math.exp(-dt * 2.2)); if (Math.abs(target - strength) < .002) strength = target;
    seaPhases(seaTime, phases.value); power.value = strength;
    if (fresh) settle(run, calm);

    // Sprung hull: slightly underdamped in pitch, so it overshoots once and recovers.
    const want = pose(run, calm), speed = Math.max(0, run.speed), trim = clamp(speed / 15, 0, 1.6) * .022 + clamp((run.speed - hull.speed) / Math.max(dt, .004), -5, 5) * .004; hull.speed = run.speed;
    const steps = Math.max(1, Math.ceil(dt * 120)), h = dt / steps;
    for (let i = 0; i < steps; i++) {
      hull.vy += ((want.y - hull.y) * 46 - hull.vy * 9.2) * h; hull.y += hull.vy * h;
      hull.vp += ((want.pitch + trim - hull.pitch) * 27 - hull.vp * 5.4) * h; hull.pitch += hull.vp * h;
      hull.vr += ((want.roll - hull.roll) * 13 - hull.vr * 4.0) * h; hull.roll += hull.vr * h;
    }
    const pitch = soft(hull.pitch, .20), roll = soft(hull.roll, .15);
    // ship.rotation still holds this frame's steering lean and hit shake from the game.
    euler.set(ship.rotation.x + pitch, run.heading, ship.rotation.z + roll, 'YXZ'); ship.position.y = form.rest + hull.y; ship.quaternion.setFromEuler(euler);

    // Bow against the water: a fast closing gap is a landing.
    const bowY = hull.y + Math.sin(pitch) * -form.bow, gap = bowY - want.bow, closing = dt > 0 ? (gapBefore - gap) / dt : 0, pace = clamp(speed / 13, 0, 1.4); gapBefore = gap; landings = Math.max(0, landings - dt);
    const hard = clamp((closing - 1.9) / 4.6, 0, 1) * pace;
    peak = Math.max(peak, closing);
    if (hard > .10 && gap < .12 && landings <= 0 && sailing) { landings = .7; burst(clamp(hard * 1.2, .14, 1.15), run, want.bow - .38, calm); impact.value = Math.max(impact.value, clamp(hard * 1.1, .16, 1)); churn = Math.max(churn, clamp(hard, .2, 1)); }
    if (gap < .05 && pace > .3 && sailing) ribbon(dt, run, want.bow - .38, clamp(.16 + -gap * 1.3 + closing * .12, 0, 1) * pace, calm);
    impact.value *= Math.exp(-dt * 1.9); churn *= Math.exp(-dt * 1.5); hero.churn = churn;
    spray.material.uniforms.uScale.value = viewHeight() / (2 * Math.tan(camera.fov * Math.PI / 360)); spray.update(dt, (x, z) => height(x, z) - .38);

    // The camera takes a share of the heave, smoothed. It only moves up and down, so the horizon never tilts.
    lift += ((calm ? 0 : hull.y * share) - lift) * (1 - Math.exp(-dt * 7));

    const far = o => Math.hypot(o.position.x - run.x, o.position.z - run.z), lay = o => sampleSea(o.position.x, o.position.z, seaTime, strength, far(o), at);
    for (const o of drones) { floaters.add(o.footprint); floaters.add(o.ring); floaters.add(o.sweep); }
    for (const v of missiles.values()) { floaters.add(v.ring); floaters.add(v.area); }
    for (const ring of effects?.rings || []) floaters.add(ring.mesh);
    floaters.prune();
    for (const b of buoys) if (b.visible) { lay(b); b.position.y = at.height - .12; b.rotation.x = clamp(at.slopeZ, -.4, .4) * -1.1; b.rotation.z = clamp(at.slopeX, -.4, .4) * 1.1; }
    if (shell?.visible) shell.position.y = hull.y; // the shield follows the hull up the wave; its own module resets it every frame
    if (support?.root?.visible) support.root.traverse(o => {
      if (o.name === 'support-collection-ring') floaters.add(o);
      else if (o.name === 'support-payload' && run.supportDrop) { lay(o); o.position.y += at.height; o.rotation.x -= at.slopeZ * .8; o.rotation.z += at.slopeX * .8; }
    });
  }
  function holdCamera() { if (enabled && lift) { camera.position.y += lift; held = lift; heldY = camera.position.y; camera.updateMatrixWorld(); } }
  /** Takes the share back, unless the game has placed the camera itself since (a new voyage, a restart). */
  function releaseCamera() { if (held && camera.position.y === heldY) camera.position.y -= held; held = 0; }

  function setEnabled(value) {
    value = !!value; if (value === enabled) { if (value) { ocean.mesh.material = seaMaterial; hero.wake.material = wakeMaterial; } return; } enabled = value; releaseCamera();
    ocean.mesh.geometry = value ? surface : before.geometry; hero.wake.material = value ? wakeMaterial : before.wake; if (value) ocean.mesh.material = seaMaterial; else if (hero.enabled) ocean.mesh.material = hero.seaMaterial;
    floaters.show(value); hero.churn = 0; fresh = true; spray.clear(); if (!value) for (const b of buoys) b.rotation.x = 0;
  }
  return {update, holdCamera, setEnabled, seaMaterial, wakeMaterial, spray, uniforms, hull, get enabled() { return enabled; }, get strength() { return strength; }, get seaTime() { return seaTime; },
    get gap() { return gapBefore; }, get lift() { return lift; }, get closing() { const p = peak; peak = 0; return p; }, waterAt: (x, z) => height(x, z) - .38, exposure,
    setStrength(value) { target = clamp(value, 0, 1.6); }, snap() { strength = target; fresh = true; }, setHull(value) { const next = value || HULL; if (next !== form) { form = next; fresh = true; } }, get form() { return form; }, setCamera(value) { share = clamp(value, 0, .5); }, setReduced(value) { forced = !!value; }, get reduced() { return reduced(); },
    stats: {triangles: surface.index.count / 3, sprites: high ? 900 : 220},
    dispose() { setEnabled(false); floaters.release(); scene.remove(spray.points); spray.dispose(); surface.dispose(); seaMaterial.dispose(); wakeMaterial.dispose(); }};
}
