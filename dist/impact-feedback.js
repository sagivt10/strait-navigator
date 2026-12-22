/**
 * What a missile does to the picture and the sound: a hit, a near miss, or a column of water.
 * Localhost comparison only, on top of the modelled vessel and the dynamic sea.
 *
 * It reads the run and never writes to it. Damage, collision, steering, scoring and replays do not know it exists.
 * Smoke, fire and fragments use the game's own particle store, water uses the sea's own spray; new here are a
 * few foam patches, one light, the scorch marks, the camera response and the synthesised sound.
 * Camera shake: full or reduced (start screen, shake=reduced, or the system's reduced motion).
 */
const clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, x));
function randomStream(seed) { let s = seed >>> 0; return () => { s = (s + 0x6D2B79F5) >>> 0; let t = Math.imul(s ^ (s >>> 15), s | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }

/** The camera can never leave these limits, however many blasts overlap. */
export const SHAKE = Object.freeze({offset: .62, push: .95, angle: .016, roll: .011, reduced: .22});
/** 1 beside the hull, 0 from 46 units out. */
export const nearness = distance => { const n = clamp(1 - (distance - 8) / 38, 0, 1); return n * n * (3 - 2 * n); };

/** A short push away from the blast on a damped spring, and a decaying tremble. Pure numbers, so it can be tested. */
export function createShake() {
  let trauma = 0, clock = 0, px = 0, py = 0, pz = 0, vx = 0, vy = 0, vz = 0; const out = {x: 0, y: 0, z: 0, pitch: 0, yaw: 0, roll: 0};
  return {out, get trauma() { return trauma; },
    kick(x, z, strength) {
      const n = Math.hypot(x, z) || 1; trauma = Math.min(1, Math.max(trauma, strength) + Math.min(trauma, strength) * .25);
      vx = clamp(vx + x / n * 13 * strength, -15, 15); vz = clamp(vz + z / n * 13 * strength, -15, 15); vy = clamp(vy + 5 * strength, -8, 8);
    },
    update(dt, scale = 1) {
      dt = clamp(dt, 0, .1); clock += dt; trauma = Math.max(0, trauma - dt * (.75 + .5 * trauma)); const steps = Math.max(1, Math.ceil(dt * 120)), h = dt / steps;
      for (let i = 0; i < steps; i++) { vx += (-px * 120 - vx * 15) * h; vy += (-py * 120 - vy * 15) * h; vz += (-pz * 120 - vz * 15) * h; px += vx * h; py += vy * h; pz += vz * h; }
      const a = trauma * trauma * scale, limit = v => clamp(v, -SHAKE.push, SHAKE.push) * scale, wave = (f, p) => (Math.sin(clock * f + p) + .55 * Math.sin(clock * f * 1.73 + p * 2.1)) / 1.55;
      out.x = limit(px) + a * SHAKE.offset * wave(47, 1); out.y = limit(py) + a * SHAKE.offset * .8 * wave(53, 2.4); out.z = limit(pz) + a * SHAKE.offset * .5 * wave(41, 4.2);
      out.pitch = a * SHAKE.angle * wave(39, .7); out.yaw = a * SHAKE.angle * wave(34, 3.3); out.roll = a * SHAKE.roll * wave(29, 5.1) * (scale < 1 ? 0 : 1);
      if (!trauma && Math.hypot(px, py, pz) < .002) out.x = out.y = out.z = 0; return out;
    },
    reset() { trauma = clock = px = py = pz = vx = vy = vz = 0; for (const k in out) out[k] = 0; }};
}

// ---- Foam, ripples and the lifted ring of water ------------------------------------
function createPatches(THREE, {sea, waves, count}) {
  const geometry = new THREE.RingGeometry(.001, 1, 56, 18).rotateX(-Math.PI / 2), list = [], group = new THREE.Group(); group.name = 'impact-water'; let next = 0;
  // A lattice of fixed random values: the texture unit blends it, so each layer of noise is one read instead of four hashes.
  const side = 256, values = new Uint8Array(side * side), pick = randomStream(5309); for (let i = 0; i < values.length; i++) values[i] = pick() * 256;
  const lattice = new THREE.DataTexture(values, side, side, THREE.RedFormat); lattice.wrapS = lattice.wrapT = THREE.RepeatWrapping; lattice.magFilter = lattice.minFilter = THREE.LinearFilter; lattice.needsUpdate = true;
  for (let i = 0; i < count; i++) {
    const own = {uAge: {value: 99}, uSize: {value: 1}, uSeed: {value: 0}, uHeat: {value: 0}, uReach: {value: 30}, uLattice: {value: lattice}};
    const material = new THREE.ShaderMaterial({name: 'Impact water', transparent: true, depthWrite: false, side: THREE.DoubleSide, uniforms: Object.assign({}, sea.uniforms, own),
      vertexShader: `${waves}
        uniform float uAge; uniform float uSize; uniform float uReach; varying vec2 vAt; varying float vFar;
        void main() {
          vec3 p = (modelMatrix * vec4(position.x * uReach, 0.0, position.z * uReach, 1.0)).xyz; vAt = position.xz * uReach; float d = length(vAt);
          // The water thrown aside travels out as one raised ring and sinks as it widens.
          float front = uSize * (2.0 + 11.0 * pow(uAge, .72)), lift = uSize * 1.5 * exp(-uAge * 1.5) * exp(-pow((d - front) / (1.3 + uAge * 1.4), 2.0)), bowl = -uSize * 1.1 * exp(-uAge * 4.5) * exp(-d * d / (5.0 * uSize));
          p.y = uWaterLevel + oceanWave(p.xz).x + .10 + lift + max(bowl, -.08);
          vec4 eye = viewMatrix * vec4(p, 1.0); float reach = length(eye.xyz); vFar = reach; gl_Position = projectionMatrix * eye;
          vec4 ahead = projectionMatrix * vec4(eye.xyz * (1.0 - min(.35 + reach * .012, 3.0) / reach), 1.0); gl_Position.z = ahead.z / ahead.w * gl_Position.w;
        }`,
      fragmentShader: /* glsl */`
        uniform float uAge; uniform float uSize; uniform float uSeed; uniform float uHeat; uniform float uReach; uniform sampler2D uLattice; varying vec2 vAt; varying float vFar;
        float noise(vec2 p) { vec2 i = floor(p), f = fract(p); return texture2D(uLattice, (i + f * f * (3.0 - 2.0 * f) + .5) / 256.0).r; }
        void main() {
          vec2 q = vAt + uSeed * 57.0; float d = length(vAt) * (1.0 + .16 * (noise(vAt * .35 + uSeed * 19.0) - .5)), front = uSize * (2.0 + 11.0 * pow(uAge, .72)), life = 1.0 - smoothstep(3.4, 5.6, uAge);
          vec2 away = vAt / max(length(vAt), .01); float streak = noise(vec2(atan(vAt.y, vAt.x) * 9.0 + uSeed * 31.0, d * .22 - uAge * .5)); // thrown water lies in rays
          float grain = noise(q * .9) * .34 + noise(q * 2.3 + away * uAge * .4) * .30 + noise(q * 5.9) * .20 + streak * .16, lace = abs(noise(q * 1.5 + 9.0) - noise(q * 2.7 - 4.0)); // veins between the holes
          // Boiling water where it struck, torn open into lace, then gone.
          float rim = uSize * (2.6 + 4.2 * (1.0 - exp(-uAge * 1.6))), inside = 1.0 - smoothstep(rim * .35, rim * 1.15, d + (grain - .5) * 3.4), open = .34 + .30 * smoothstep(.1, 4.2, uAge);
          float foam = inside * max(smoothstep(open, open + .16, grain + .10 * inside), (1.0 - smoothstep(.02, .10 + .05 * inside, lace)) * .75 * (1.0 - smoothstep(1.2, 4.8, uAge)));
          float lip = exp(-pow((d - front) / (.5 + uAge * .4), 2.0)) * smoothstep(.40, .66, grain + .16 * exp(-uAge * 2.0)) * exp(-uAge * 1.1);
          // Rings following the first one: light on the near slope, dark on the far one.
          float step_ = 2.5 + uAge * .5, phase = (d - front) / step_ * 6.2832, train = step(d, front) * exp(-(front - d) / (step_ * 2.6)) * exp(-uAge * .6) * smoothstep(uSize * 1.5, uSize * 4.0, d), slope = sin(phase);
          float white = clamp(foam * .88 + lip * .62, 0.0, 1.0) * life, ring = abs(slope) * train * .34 * life, glow = uHeat * exp(-uAge * 7.0) * exp(-d * d / (40.0 * uSize));
          vec3 colour = mix(slope > 0.0 ? vec3(.78, .90, .92) : vec3(.015, .10, .12), vec3(1.0, 1.02, 1.02) * (.80 + .25 * grain), white / max(white + ring, .001));
          float alpha = clamp(white + ring * (1.0 - white), 0.0, .94) * exp(-max(vFar - 60.0, 0.0) * .0045) * (1.0 - smoothstep(uReach * .82, uReach, length(vAt)));
          colour = mix(colour, vec3(2.4, 1.15, .42), clamp(glow, 0.0, .8)); alpha = max(alpha, glow * .6); if (alpha < .006) discard;
          gl_FragColor = vec4(colour, alpha);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`});
    const mesh = new THREE.Mesh(geometry, material); mesh.name = 'impact-water-patch'; mesh.visible = false; mesh.frustumCulled = false; mesh.renderOrder = 2; group.add(mesh); list.push({mesh, own, material});
  }
  return {group, list,
    open(x, z, size, seed, heat) { const p = list[next]; next = (next + 1) % count; p.mesh.position.set(x, 0, z); p.mesh.updateMatrixWorld(); p.own.uAge.value = 0; p.own.uSize.value = size; p.own.uSeed.value = seed; p.own.uHeat.value = heat; p.own.uReach.value = 6 + 30 * size; p.mesh.visible = true; },
    update(dt) { for (const p of list) if (p.mesh.visible) { p.own.uAge.value += dt; if (p.own.uAge.value > 5.6) { p.mesh.visible = false; p.own.uAge.value = 99; } } },
    clear() { for (const p of list) p.mesh.visible = false; },
    dispose() { geometry.dispose(); lattice.dispose(); for (const p of list) p.material.dispose(); }};
}

// ---- Sound -----------------------------------------------------------------------
/** Plays through the game's own master volume, so mute, pause and the limiter keep working. */
export function createBlastSound(soundscape, random) {
  let context = null, noise = null, veil = null, playing = new Set();
  function ready() {
    const c = soundscape?.ctx; if (!c || c.state !== 'running' || soundscape.paused || soundscape.muted || soundscape.dead || !soundscape.master) return null;
    if (c !== context) {
      context = c; playing = new Set(); noise = c.createBuffer(1, Math.floor(c.sampleRate * 2.5), c.sampleRate); const a = noise.getChannelData(0); for (let i = 0; i < a.length; i++) a[i] = random() * 2 - 1;
      // The veil sits between the game's volume and its limiter. Fully open it changes nothing that can be heard.
      const limiter = soundscape.nodes?.find(n => n.threshold && n.ratio); veil = null;
      if (limiter) { veil = c.createBiquadFilter(); veil.type = 'lowpass'; veil.Q.value = .5; veil.frequency.value = 20000; soundscape.master.disconnect(); soundscape.master.connect(veil); veil.connect(limiter); soundscape.nodes.push(veil); }
    }
    return c;
  }
  function burst(c, at, {type, from, to, q = .7, gain, attack = .004, length, rate = 1}) {
    const s = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain(); s.buffer = noise; s.playbackRate.value = rate; f.type = type; f.Q.value = q; f.frequency.setValueAtTime(from, at); f.frequency.exponentialRampToValueAtTime(to, at + length);
    g.gain.setValueAtTime(.0001, at); g.gain.linearRampToValueAtTime(gain, at + attack); g.gain.exponentialRampToValueAtTime(.0001, at + length); s.connect(f); f.connect(g); g.connect(soundscape.master); s.start(at, random() * .4, length + .05); return [s, f, g];
  }
  return {
    /** distance from the ship. hit: the hull itself. water: 0..1, how much of it is splash. */
    play({distance = 0, hit = false, water = 1, size = 1}) {
      const c = ready(); if (!c || playing.size >= 4) return false; const level = (hit ? 1 : .8 / (1 + Math.pow(distance / 30, 1.6))) * size; if (level < .03) return false;
      const at = c.currentTime + Math.min(.6, distance / 330), dull = clamp(1 - distance / 190, .14, 1), tune = .9 + random() * .2, nodes = [];
      nodes.push(...burst(c, at, {type: 'lowpass', from: (hit ? 3200 : 1500) * dull * tune, to: 70, gain: .62 * level, length: hit ? 1.5 : 1.15, rate: .8 * tune}));
      if (hit) nodes.push(...burst(c, at, {type: 'bandpass', from: 2400, to: 500, q: 1.2, gain: .30, length: .16}), ...burst(c, at + .05, {type: 'bandpass', from: 340 * tune, to: 210, q: 9, gain: .55, length: .7}));
      if (water) nodes.push(...burst(c, at + .12, {type: 'bandpass', from: 1900 * dull * tune, to: 620, q: .5, gain: .26 * level * water, attack: .16, length: 1.7}));
      // The weight under it: a tone that falls out of hearing.
      const o = c.createOscillator(), g = c.createGain(); o.type = 'sine'; o.frequency.setValueAtTime((hit ? 82 : 66) * tune, at); o.frequency.exponentialRampToValueAtTime(27, at + .75); g.gain.setValueAtTime(.0001, at); g.gain.linearRampToValueAtTime((hit ? .75 : .5) * level, at + .012); g.gain.exponentialRampToValueAtTime(.0001, at + (hit ? 1.1 : .8)); o.connect(g); g.connect(soundscape.master); o.start(at); o.stop(at + 1.2); nodes.push(o, g);
      const voice = {}; playing.add(voice); nodes[0].onended = () => { playing.delete(voice); for (const n of nodes) n.disconnect(); };
      if (hit && veil) { const f = veil.frequency, now = c.currentTime; f.cancelScheduledValues(now); f.setValueAtTime(20000, now + .10); f.exponentialRampToValueAtTime(620, now + .22); f.setValueAtTime(620, now + .55); f.exponentialRampToValueAtTime(20000, now + 1.75); }
      return true;
    },
    /** A rocket motor lighting up on the shore. */
    launch(distance) { const c = ready(), level = .30 / (1 + Math.pow(distance / 70, 1.5)); if (!c || playing.size >= 4 || level < .02) return false; const at = c.currentTime + Math.min(.5, distance / 330), nodes = [...burst(c, at, {type: 'bandpass', from: 320, to: 1300, q: .6, gain: level, attack: .12, length: 1.5}), ...burst(c, at, {type: 'lowpass', from: 420, to: 90, gain: level * .8, length: .7})], voice = {}; playing.add(voice); nodes[0].onended = () => { playing.delete(voice); for (const n of nodes) n.disconnect(); }; return true; },
    clear() { if (veil && context) { veil.frequency.cancelScheduledValues(context.currentTime); veil.frequency.value = 20000; } }
  };
}

// ---- Choice of shake -------------------------------------------------------------
const STORE = 'strait-navigator-camera-shake';
export function shakeChoice(place = globalThis.location, storage) {
  const asked = new URLSearchParams(place?.search || '').get('shake'); if (['full', 'reduced'].includes(asked)) return asked; try { return (storage ?? globalThis.localStorage)?.getItem(STORE) === 'reduced' ? 'reduced' : 'full'; } catch { return 'full'; }
}
function addChoice(document, after, value, change) {
  if (!after?.after || !document?.createElement) return; const b = document.createElement('button'); b.type = 'button'; b.id = 'shake-choice'; b.style.cssText = 'all:unset;display:block;box-sizing:border-box;min-height:40px;margin:8px 0 0;padding:11px 4px;cursor:pointer;font-size:12px;color:#b2c7c7;text-decoration:underline;text-underline-offset:3px';
  const paint = () => { b.textContent = `Camera shake: ${value === 'reduced' ? 'reduced' : 'full'}`; b.setAttribute('aria-pressed', String(value === 'reduced')); }; b.addEventListener('click', () => { value = value === 'reduced' ? 'full' : 'reduced'; try { globalThis.localStorage?.setItem(STORE, value); } catch {} change(value); paint(); }); paint(); after.after(b);
}

/** Null unless the modelled assets and the dynamic sea are both on. */
export function installImpactFeedback(THREE, {assets, sea, waves, document = globalThis.document, after, ...options}) {
  if (!assets || !sea) return null; const feedback = createImpactFeedback(THREE, {assets, sea, waves, ...options}); const choice = shakeChoice(); feedback.setReduced(choice === 'reduced'); addChoice(document, after, choice, v => feedback.setReduced(v === 'reduced')); return feedback;
}

export function createImpactFeedback(THREE, {assets, sea, waves, scene, ship, camera, effects, soundscape, quality = 'high'}) {
  const high = quality !== 'mobile', random = randomStream(8128), shake = createShake(), patches = createPatches(THREE, {sea, waves, count: high ? 6 : 4}), sound = createBlastSound(soundscape, random), jets = [], marks = [], held = {on: false, before: new THREE.Vector3(), after: new THREE.Vector3()};
  scene.add(patches.group); let forced = false, warm = 3, flash = 0, emberRest = 0, shown = 2; const ray = new THREE.Raycaster(), from = new THREE.Vector3(), to = new THREE.Vector3(), v = new THREE.Vector3();
  // One light for the whole voyage, dark until it is needed: adding it later would rebuild every material mid-game.
  const light = high ? new THREE.PointLight(0xff9a48, 0, 46, 2) : null; if (light) { light.name = 'impact-light'; scene.add(light); }
  // Burns are painted by the hull's own material around up to two points, so they follow every edge of the model.
  const burns = {value: [new THREE.Vector4(), new THREE.Vector4()]}; for (const at of burns.value) marks.push({at, visible: false}); let hullMesh = null, restoreHull = null;
  function paintHull() {
    const mesh = assets.models.vessel?.group.getObjectByName('patrol_hull'); if (!mesh || mesh === hullMesh) return; hullMesh = mesh; const m = mesh.material, before = m.onBeforeCompile, key = m.customProgramCacheKey;
    m.onBeforeCompile = (shader, renderer) => {
      before.call(m, shader, renderer); shader.uniforms.uBurns = burns; shader.vertexShader = `varying vec3 vBurnAt;\n${shader.vertexShader}`.replace('#include <begin_vertex>', '#include <begin_vertex>\n vBurnAt = position;');
      shader.fragmentShader = `uniform vec4 uBurns[2]; varying vec3 vBurnAt;\n${shader.fragmentShader}`.replace('#include <map_fragment>', `#include <map_fragment>
        for (int i = 0; i < 2; i++) if (uBurns[i].w > 0.0) { vec3 off = (vBurnAt - uBurns[i].xyz) / uBurns[i].w; float r = length(off) + .13 * sin(off.x * 9.0 + off.z * 6.0) + .09 * sin(off.z * 17.0 - off.y * 11.0); diffuseColor.rgb *= mix(vec3(1.0), vec3(.07, .06, .055), 1.0 - smoothstep(.30, 1.0, r)); }`);
    };
    m.customProgramCacheKey = () => `burnt ${key.call(m)}`; m.needsUpdate = true; restoreHull = () => { m.onBeforeCompile = before; m.customProgramCacheKey = key; m.needsUpdate = true; };
  }
  // Smoke and spray thin out right in front of the lens: the close camera sails through them.
  const lens = {value: 0}, smokeMaterial = effects.material, smokeVertex = smokeMaterial?.vertexShader;
  if (smokeMaterial) { smokeMaterial.uniforms.uLens = lens; smokeMaterial.vertexShader = `uniform float uLens;\n${smokeVertex}`.replace('p.xy+=position.xy*extent;', 'opacityParticle*=mix(1.0,smoothstep(3.0,11.0,-p.z-max(extent.x,0.0)*.25),uLens);\n p.xy+=position.xy*extent;'); smokeMaterial.needsUpdate = true; }
  const scale = () => forced || sea.reduced ? SHAKE.reduced : 1, active = () => assets.enabled && assets.vessel && sea.enabled;
  const spread = k => (random() - .5) * 2 * k;

  /** Water going up. Each column has its own height, lean and number of jets, and is fed for a moment instead of appearing at once. */
  function column(x, z, size, lean = [0, 0]) {
    const jetsHere = 1 + Math.floor(random() * 2.6), tall = .82 + random() * .4;
    for (let j = 0; j < jetsHere; j++) jets.push({x: x + (j ? spread(1.1 * size) : 0), z: z + (j ? spread(1.1 * size) : 0), size, up: (j ? .55 + random() * .3 : 1) * tall, lx: lean[0] + spread(1.5), lz: lean[1] + spread(1.5), age: -j * .05, left: Math.round((high ? 230 : 52) * size * (j ? .45 : 1) * (sea.reduced ? .6 : 1)), total: 0, life: .42 + random() * .12});
    for (const jet of jets) jet.total ||= jet.left; if (jets.length > 14) jets.splice(0, jets.length - 14);
    // The skirt of water thrown out flat.
    const n = Math.round((high ? 70 : 18) * size); for (let i = 0; i < n; i++) { const a = random() * 6.283, out = (5 + random() * 9) * size, mist = random() < .45 ? 1 : 0; sea.spray.emit({x: x + Math.cos(a) * size, z: z + Math.sin(a) * size, y: sea.waterAt(x, z) + .3, vx: Math.cos(a) * out + lean[0], vz: Math.sin(a) * out + lean[1], vy: (2 + random() * 5) * size, life: .7 + random() * .7, size: .7 + random() * 1.1, grow: mist ? 3.4 : 1, drag: mist ? 1.3 : .5, fall: 10, mist, alpha: mist ? .5 : .85}); }
  }
  function feed(dt) {
    for (let i = jets.length - 1; i >= 0; i--) {
      const j = jets[i]; j.age += dt; if (j.age < 0) continue; const due = j.age >= j.life ? j.left : Math.min(j.left, Math.ceil(j.total * dt / j.life)), y = sea.waterAt(j.x, j.z);
      for (let k = 0; k < due; k++) {
        // Fast in the core, slower and wider outside; the last water to leave is the weakest.
        const h = random() * (1 - .45 * Math.min(1, j.age / j.life)), mist = random() < .62 ? 1 : 0, up = (6 + 24 * h) * j.up * Math.sqrt(j.size), side = (2.9 - 2.5 * h) * j.size, a = random() * 6.283;
        sea.spray.emit({x: j.x + Math.cos(a) * .5 * j.size, z: j.z + Math.sin(a) * .5 * j.size, y: y + random() * up * .05, vx: Math.cos(a) * side + j.lx * h, vz: Math.sin(a) * side + j.lz * h, vy: up, life: (mist ? .9 : 1.1) + h * 1.2, size: (mist ? 2.3 - 1.1 * h : 1.1) * (.7 + random() * .7), grow: mist ? 1.5 : .8, drag: mist ? .34 : .12, fall: mist ? 17 : 19, mist, alpha: mist ? .40 + random() * .25 : .95});
      }
      j.left -= due; if (j.left <= 0) jets.splice(i, 1);
    }
  }
  const smoke = (x, y, z, n, dark, wx = 0, wz = 0) => { for (let i = 0; i < n; i++) effects._emit(x + spread(1), y + random() * 1.5, z + spread(1), spread(1.4) + wx, 2.4 + random() * 3, spread(1.4) + wz, 1.1 + random() * 1.3, 1.5 + random() * 1.2, dark ? 2 : 3, dark ? .55 : .3, 2 + random() * 1.4); };
  /** Glowing and dark fragments that arc into the sea. */
  function debris(x, y, z, dx, dz, n) { for (let i = 0; i < n; i++) { const hot = i % 3 === 0, a = random() * 6.283, out = 3 + random() * 8; effects._emit(x, y, z, Math.cos(a) * out + dx * 3, 6 + random() * 9, Math.sin(a) * out + dz * 3, hot ? .42 : .16 + random() * .22, hot ? .7 : 1.1 + random() * .4, hot ? 0 : 2, .95, 0, 17, hot ? 1 : 1.3); } }

  function rock(run, dx, dz, strength) { // the hull is pushed over by the blast and its own springs bring it back
    const right = dx * Math.cos(run.heading) - dz * Math.sin(run.heading), hull = sea.hull; hull.vr = clamp(hull.vr - right * .75 * strength, -.9, .9); hull.vy = clamp(hull.vy + 1.6 * strength, -2.4, 2.4); hull.vp = clamp(hull.vp + spread(.22) * strength, -.5, .5);
  }
  /** Where the blast meets the hull: the nearest point of the side it came from. */
  function strikePoint(run, x, z) {
    const s = Math.sin(run.heading), c = Math.cos(run.heading), rx = x - run.x, rz = z - run.z, right = rx * c - rz * s, aft = rx * s + rz * c, side = Math.abs(right) < .3 ? (random() < .5 ? -1 : 1) : Math.sign(right), along = clamp(aft, -3.2, 5.2);
    return {x: run.x + c * side * 1.25 + s * along, z: run.z - s * side * 1.25 + c * along, side, along, dx: -c * side, dz: s * side};
  }
  function scorch(hit) {
    const m = marks.find(o => !o.visible); if (!hullMesh || !m) return false; ship.updateMatrixWorld(true);
    from.set(hit.side * 4.5, 6, hit.along); to.set(hit.side * .55, 0, hit.along); ship.localToWorld(from); ship.localToWorld(to); ray.set(from, to.sub(from).normalize()); ray.far = 12; const found = ray.intersectObject(hullMesh, false)[0]; if (!found) return false;
    v.copy(found.point); hullMesh.worldToLocal(v); m.at.set(v.x, v.y, v.z, (1.15 + random() * .35) / hullMesh.scale.x); m.visible = true; return true;
  }
  const clean = m => { m.visible = false; m.at.w = 0; };

  return {
    get active() { return active(); }, shake, patches, marks, jets, light, get reduced() { return scale() < 1; }, setReduced(value) { forced = !!value; },
    /** A missile reached its mark. hit: the game has just taken a life for it. */
    missile(run, m, hit) {
      const dx = run.x - m.x, dz = run.z - m.z, distance = Math.hypot(dx, dz), near = nearness(distance), n = distance || 1, seed = random(), size = .9 + random() * .28;
      patches.open(m.x, m.z, size, seed, .9); const w = sea.waterAt(m.x, m.z); for (let i = 0; i < 3; i++) effects._emit(m.x, w + 1 + i * .6, m.z, 0, 4, 0, 2.4, .16 + i * .05, 0, .8, 7);
      // A near miss throws its water towards the ship, so the side it came from can be seen.
      column(m.x, m.z, size, hit ? [0, 0] : [dx / n * 5 * near, dz / n * 5 * near]); smoke(m.x, w + 2, m.z, high ? 6 : 3, false);
      if (hit) {
        const p = strikePoint(run, m.x, m.z), y = ship.position.y + 1.6, worst = run.health <= 0; for (let i = 0; i < 12; i++) effects._emit(p.x + spread(.8), y + random(), p.z + spread(.8), spread(3) - p.dx * 2, 2 + random() * 4, spread(3) - p.dz * 2, 1.5 + random() * 1.6, .28 + random() * .3, 0, .95, 5);
        const way = run.speed * .6, sx = -Math.sin(run.heading) * way, sz = -Math.cos(run.heading) * way; smoke(p.x, y, p.z, worst ? 18 : 11, true, sx - p.dx * 3, sz - p.dz * 3); debris(p.x, y, p.z, -p.dx, -p.dz, high ? 20 : 11); column(p.x - p.dx * 1.5, p.z - p.dz * 1.5, .55, [-p.dx * 2, -p.dz * 2]); scorch(p);
        if (light) { light.position.set(p.x - p.dx * 1.5, y + 1.5, p.z - p.dz * 1.5); flash = 1; } shake.kick(p.dx, p.dz, 1); rock(run, p.dx, p.dz, 1); sound.play({hit: true, water: .6});
      } else {
        if (near > 0) { shake.kick(dx / n, dz / n, .5 * near); rock(run, dx / n, dz / n, .6 * near); if (light && near > .2) { light.position.set(m.x, w + 3, m.z); flash = Math.max(flash, .35 * near); } } sound.play({distance});
      }
      return {near, distance};
    },
    /** A drone's beam cost a life: felt, but nothing exploded. */
    beam(run) { shake.kick(Math.cos(run.heading), -Math.sin(run.heading), .42); },
    /** Something smaller fell into the sea. */
    splash(run, x, z, size = .5) { patches.open(x, z, size, random(), 0); column(x, z, size); sound.play({distance: Math.hypot(run.x - x, run.z - z), size: .45}); },
    launch(distance) { sound.launch(distance); },
    /** Before the sea moves the camera back to where the game left it. */
    release() { if (held.on) { held.on = false; if (camera.position.equals(held.after)) camera.position.copy(held.before); } },
    update(dt, run) {
      patches.update(dt); if (!active()) { patches.clear(); jets.length = 0; shake.reset(); flash = 0; if (light) light.intensity = 0; marks.forEach(clean); lens.value = 0; return; }
      paintHull(); lens.value = 1;
      if (warm > 0) { warm--; const p = patches.list[0]; if (p.own.uAge.value > 50) p.mesh.visible = warm > 0; }
      feed(dt); flash = Math.max(0, flash - dt * (1.8 + flash * 4)); if (light) light.intensity = 420 * flash * flash * (scale() < 1 ? .5 : 1);
      // Repairs clean the hull: never more marks than lives lost.
      const lost = clamp(2 - run.health, 0, 2); if (run.health > shown) for (let i = marks.length - 1; i >= lost; i--) clean(marks[i]); shown = run.health;
      emberRest += dt; if (emberRest > (lost > 1 ? .06 : .10)) { emberRest = 0; for (const m of marks) if (m.visible) { hullMesh.localToWorld(v.set(m.at.x, m.at.y, m.at.z)); effects._emit(v.x, v.y + .5, v.z, .8 - Math.sin(run.heading) * run.speed * .92, 2.6 + random(), spread(.3) - Math.cos(run.heading) * run.speed * .92, .65, 1.6 + random() * .6, 2, .42 + .15 * lost, 1.5); if (random() < .3 * lost) effects._emit(v.x, v.y, v.z, spread(.4), 1.4, spread(.4), .4 + .2 * lost, .28, 0, .7, .6); } }
    },
    /** After the camera is placed and aimed for this frame. */
    holdCamera(dt) {
      const o = shake.update(dt, active() ? scale() : 0); if (!(o.x || o.y || o.z || o.pitch || o.yaw || o.roll)) return;
      held.before.copy(camera.position); camera.position.x += o.x; camera.position.y += o.y; camera.position.z += o.z; camera.rotateX(o.pitch); camera.rotateY(o.yaw); camera.rotateZ(o.roll); held.after.copy(camera.position); held.on = true; camera.updateMatrixWorld();
    },
    reset() { this.release(); shake.reset(); patches.clear(); jets.length = 0; flash = 0; shown = 2; emberRest = 0; if (light) light.intensity = 0; marks.forEach(clean); sound.clear(); },
    dispose() { this.reset(); scene.remove(patches.group); patches.dispose(); if (light) scene.remove(light); restoreHull?.(); if (smokeMaterial) { smokeMaterial.vertexShader = smokeVertex; delete smokeMaterial.uniforms.uLens; smokeMaterial.needsUpdate = true; } }
  };
}
