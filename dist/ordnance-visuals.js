/**
 * Missiles in flight and supply drops, redrawn for the cinematic look. All procedural: no model files.
 *
 * The run decides where everything is and when; this module only reads it. Flight smoke is computed from the
 * missile's own path, so it joins launcher, missile and splash, freezes with a pause and needs no stored points.
 * Crates keep their kind colour, the badge and the collection ring of support-visuals.js, which still places them.
 */
const clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, x)), ease = x => { x = clamp(x, 0, 1); return x * x * (3 - 2 * x); };
export const IGNITION = .7, SMOKE_LIFE = 3.2; // the game shows a missile .7 s after its warning starts

/** Seconds of flight, how much of it is done, and whether it has ended. */
export function flight(m, now) {
  const length = Math.max(.1, m.impactAt - m.start - IGNITION), age = now - m.start - IGNITION, stop = m.intercepted ? clamp((m.interceptedAt ?? now) - m.start - IGNITION, 0, length) : length;
  return {length, age, stop, flying: age > 0 && age < stop};
}

// ---- Geometry -------------------------------------------------------------------
function merged(THREE, parts) {
  const at = [], normal = [], colour = [], tint = new THREE.Color();
  for (const [shape, hex, shade] of parts) { const g = shape.index ? shape.toNonIndexed() : shape, p = g.attributes.position, n = g.attributes.normal; tint.set(hex); for (let i = 0; i < p.count; i++) { at.push(p.getX(i), p.getY(i), p.getZ(i)); normal.push(n.getX(i), n.getY(i), n.getZ(i)); const k = shade ? shade(p.getX(i), p.getY(i), p.getZ(i)) : 1; colour.push(tint.r * k, tint.g * k, tint.b * k); } if (g !== shape) g.dispose(); shape.dispose(); }
  const out = new THREE.BufferGeometry(); out.setAttribute('position', new THREE.Float32BufferAttribute(at, 3)); out.setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3)); out.setAttribute('color', new THREE.Float32BufferAttribute(colour, 3)); out.computeBoundingSphere(); return out;
}
/** Points along +y, like the game's own. */
function missileGeometry(THREE) {
  const tube = (a, b, h, y, c) => [new THREE.CylinderGeometry(a, b, h, 16).translate(0, y, 0), c], parts = [tube(.30, .30, 2.5, -.1, '#dfe3dd'), tube(.305, .305, .20, .78, '#c8402c'), tube(.305, .305, .10, -.72, '#c8402c'), tube(.16, .30, .62, 1.46, '#39434a'), tube(.02, .16, .42, 1.98, '#14191d'), tube(.30, .24, .22, -1.46, '#31383d'), tube(.25, .19, .16, -1.63, '#15181a')];
  for (let i = 0; i < 4; i++) { const a = i * Math.PI / 2 + Math.PI / 4, fin = (w, h, y, r) => { const g = new THREE.BoxGeometry(w, h, .05), p = g.attributes.position; for (let k = 0; k < p.count; k++) if (p.getX(k) > 0 && p.getY(k) > 0) p.setY(k, p.getY(k) - h * .55); g.computeVertexNormals(); return [g.translate(r, y, 0).rotateY(a), '#59656b']; }; parts.push(fin(.46, .74, -1.12, .50), fin(.24, .34, .42, .40)); }
  return merged(THREE, parts);
}
/** Planked crate with steel corners. The second geometry is everything painted in the colour of its contents. */
function crateGeometry(THREE) {
  const wood = ['#a67c4d', '#b58a58', '#98703f', '#ad8350', '#bd9363'], solid = [], tint = []; let n = 0;
  const box = (w, h, d, x, y, z) => new THREE.BoxGeometry(w, h, d).translate(x, y, z), plank = (...q) => solid.push([box(...q), wood[(n++ * 3) % 5]]), steel = (...q) => solid.push([box(...q), '#3d464a']);
  solid.push([box(2.12, 1.5, 1.88, 0, 0, 0), '#3a2b1b']);
  for (let i = 0; i < 4; i++) { const y = -.60 + i * .40; for (const s of [-1, 1]) { plank(2.2, .36, .10, 0, y, s * .98); plank(.10, .36, 1.94, s * 1.10, y, 0); } }
  for (let i = 0; i < 5; i++) plank(.43, .10, 2.06, -.90 + i * .45, .82, 0);
  for (const x of [-1, 1]) for (const z of [-1, 1]) steel(.22, 1.74, .22, x * 1.09, .01, z * .97);
  for (const z of [-1, 1]) steel(2.3, .12, .14, 0, .84, z * .99); for (const x of [-1, 1]) steel(.14, .12, 2.1, x * 1.11, .84, 0);
  for (const x of [-.62, .62]) { tint.push([box(.26, .045, 2.2, x, .895, 0), '#ffffff']); for (const z of [-1, 1]) tint.push([box(.26, 1.62, .05, x, .05, z * 1.055), '#ffffff']); }
  for (const x of [-1, 1]) tint.push([box(.05, .72, 1.10, x * 1.17, .12, 0), '#ffffff']);
  for (const z of [-1, 1]) tint.push([new THREE.CapsuleGeometry(.27, 2.0, 4, 10).rotateZ(Math.PI / 2).translate(0, -.62, z * 1.24), '#ffffff', (x, y) => .72 + .28 * (y + .9)]);
  for (const x of [-1, 1]) tint.push([new THREE.CapsuleGeometry(.27, 1.7, 4, 10).rotateX(Math.PI / 2).translate(x * 1.38, -.62, 0), '#ffffff', (_, y) => .72 + .28 * (y + .9)]);
  return {solid: merged(THREE, solid), tint: merged(THREE, tint)};
}
const GORES = 16, RADIUS = 3.7, HEM = 3.9;
/** A point on the canopy: s round the gores, t from the vent (0) to the hem (1). Cloth bulges between the seams. */
function canopyPoint(gore, u, t) {
  const a = (gore + u) / GORES * Math.PI * 2, polar = .13 + t * 1.42, swell = Math.sin(Math.PI * u), r = RADIUS * Math.sin(polar) * (1 + .085 * swell * t); return [Math.cos(a) * r, HEM + RADIUS * .80 * Math.cos(polar) + .34 * swell * t * t, Math.sin(a) * r];
}
function canopyGeometry(THREE, odd) {
  const at = [], colour = [], sway = [], index = [], across = 4, down = 8;
  for (let g = odd; g < GORES; g += 2) { const base = at.length / 3; for (let j = 0; j <= down; j++) for (let i = 0; i <= across; i++) { const t = j / down; at.push(...canopyPoint(g, i / across, t)); const k = (i % across ? 1 : .74) * (j === down ? .80 : 1); colour.push(k, k, k); sway.push(t * t); } for (let j = 0; j < down; j++) for (let i = 0; i < across; i++) { const a = base + j * (across + 1) + i, b = a + across + 1; index.push(a, b, a + 1, a + 1, b, b + 1); } }
  const out = new THREE.BufferGeometry(); out.setAttribute('position', new THREE.Float32BufferAttribute(at, 3)); out.setAttribute('color', new THREE.Float32BufferAttribute(colour, 3)); out.setAttribute('aSway', new THREE.Float32BufferAttribute(sway, 1)); out.setIndex(index); out.computeVertexNormals(); return out;
}
function cordGeometry(THREE) {
  const at = [], sway = []; for (let g = 0; g < GORES; g++) { const p = canopyPoint(g, 0, 1), x = p[0] > 0 ? 1 : -1, z = p[2] > 0 ? 1 : -1, knot = [x * .42, 1.75, z * .38]; at.push(...knot, ...p); sway.push(0, 1); if (g % 4 === 0) { const a = (g + 2) / GORES * Math.PI * 2, cx = Math.cos(a) > 0 ? 1 : -1, cz = Math.sin(a) > 0 ? 1 : -1; at.push(cx * 1.09, .86, cz * .97, cx * .42, 1.75, cz * .38); sway.push(0, 0); } }
  const out = new THREE.BufferGeometry(); out.setAttribute('position', new THREE.Float32BufferAttribute(at, 3)); out.setAttribute('aSway', new THREE.Float32BufferAttribute(sway, 1)); return out;
}

const NOISE = /* glsl */`
  float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
  float noise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y); }`;

/** Null unless the modelled assets and the dynamic sea are both on. */
export function installOrdnance(THREE, {assets, sea, support, ...options}) { return assets && sea && support ? createOrdnance(THREE, {assets, sea, support, ...options}) : null; }

export function createOrdnance(THREE, {assets, sea, waves, scene, ship, support, effects, blast = null, quality = 'high'}) {
  const high = quality !== 'mobile', owned = [], own = o => { owned.push(o); return o; }, time = {value: 0}, additive = {transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide};
  const active = () => assets.enabled && sea.enabled; let warm = 3, idle = 0, landed = null, lifted = null, v = new THREE.Vector3(), w = new THREE.Vector3();

  // ---- Missiles ----
  const bodyShape = own(missileGeometry(THREE)), bodyMaterial = own(new THREE.MeshStandardMaterial({vertexColors: true, roughness: .42, metalness: .30, emissive: '#2a1a10', emissiveIntensity: .6}));
  const flameShape = own(new THREE.CylinderGeometry(.20, .02, 3.0, 14, 10, true).translate(0, -3.2, 0)), flameMaterial = own(new THREE.ShaderMaterial({name: 'Missile flame', ...additive, uniforms: {uTime: time},
    vertexShader: 'uniform float uTime; varying float vDown; varying float vEdge; void main() { vDown = clamp((-1.7 - position.y) / 3.0, 0.0, 1.0); vec3 p = position; p.xz *= 1.0 + .9 * sin(vDown * 3.1416) * (1.0 + .18 * sin(uTime * 47.0 - vDown * 9.0)); p.y = mix(-1.7, p.y, .80 + .16 * sin(uTime * 61.0) + .09 * sin(uTime * 37.0)); vec4 e = modelViewMatrix * vec4(p, 1.0); vEdge = abs(dot(normalize(normalMatrix * vec3(normal.x, 0.0, normal.z)), normalize(-e.xyz))); gl_Position = projectionMatrix * e; }',
    fragmentShader: 'varying float vDown; varying float vEdge; void main() { float a = pow(1.0 - vDown, 1.5) * smoothstep(.0, .7, vEdge); vec3 c = mix(vec3(2.6, 2.2, 1.5), vec3(2.2, .62, .10), smoothstep(.0, .55, vDown)); gl_FragColor = vec4(c * a, 1.0);\n#include <tonemapping_fragment>\n#include <colorspace_fragment>\n}'}));
  const glowShape = own(new THREE.PlaneGeometry(2, 2)), glowMaterial = own(new THREE.ShaderMaterial({name: 'Missile glow', ...additive, uniforms: {uTime: time},
    // Never smaller than a few pixels, so a missile can be found against the cliffs from far away.
    vertexShader: 'uniform float uTime; varying vec2 vAt; void main() { vAt = position.xy; vec4 e = modelViewMatrix * vec4(0.0, -1.9, 0.0, 1.0); e.xy += position.xy * max(1.5, -e.z * .020) * (.92 + .10 * sin(uTime * 53.0)); gl_Position = projectionMatrix * e; }',
    fragmentShader: 'varying vec2 vAt; void main() { float r = length(vAt), a = pow(max(0.0, 1.0 - r), 2.6); gl_FragColor = vec4(vec3(1.9, .82, .26) * a + vec3(1.4, 1.2, .9) * pow(max(0.0, 1.0 - r * 2.6), 2.0), 1.0);\n#include <tonemapping_fragment>\n#include <colorspace_fragment>\n}'}));
  const bodies = Array.from({length: 4}, () => { const g = new THREE.Group(); g.name = 'missile-model'; const body = new THREE.Mesh(bodyShape, bodyMaterial), flame = new THREE.Mesh(flameShape, flameMaterial), glow = new THREE.Mesh(glowShape, glowMaterial); body.scale.setScalar(1.15); glow.frustumCulled = false; glow.renderOrder = flame.renderOrder = 4; g.add(body, flame, glow); g.visible = false; scene.add(g); return {g, owner: null}; });

  // Smoke: one ribbon for each flight, placed entirely in the vertex stage from the path the game flies.
  const steps = high ? 72 : 40, ribbonShape = own(new THREE.BufferGeometry()), ribbonAt = [], ribbonIndex = []; for (let i = 0; i <= steps; i++) ribbonAt.push(i / steps, -1, 0, i / steps, 1, 0); for (let i = 0; i < steps; i++) { const a = i * 2; ribbonIndex.push(a, a + 1, a + 2, a + 2, a + 1, a + 3); } ribbonShape.setAttribute('position', new THREE.Float32BufferAttribute(ribbonAt, 3)); ribbonShape.setIndex(ribbonIndex);
  const ribbonMaterial = own(new THREE.ShaderMaterial({name: 'Missile smoke', transparent: true, depthWrite: false, side: THREE.DoubleSide, uniforms: {uFrom: {value: new THREE.Vector2()}, uTo: {value: new THREE.Vector2()}, uAge: {value: 99}, uStop: {value: 1}, uLength: {value: 1}, uSeed: {value: 0}, uSun: {value: new THREE.Vector3(0, 1, 0)}},
    vertexShader: `uniform vec2 uFrom; uniform vec2 uTo; uniform float uAge; uniform float uStop; uniform float uLength; uniform float uSeed; varying float vAge; varying float vSide; varying float vRun; varying float vUp; varying float vFar; ${NOISE}
      vec3 path(float p) { return vec3(mix(uFrom.x, uTo.x, p), 5.0 * (1.0 - p) + sin(p * 3.14159) * 12.0, mix(uFrom.y, uTo.y, p)); }
      vec3 drift(float p, float a) { float n = p * 13.0 + uSeed * 40.0; return vec3(.55 * a, .30 * a, .12 * a) + (vec3(noise(vec2(n, a * .5)), noise(vec2(n + 31.0, a * .5)), noise(vec2(n + 67.0, a * .5))) - .5) * 1.5 * a; }
      void main() {
        float end = min(uAge, uStop), born = position.x * end, p = born / uLength, a = uAge - born; vAge = a / ${SMOKE_LIFE.toFixed(1)}; vSide = position.y;
        vec3 at = path(p) + drift(p, a), next = path(p + .01) + drift(p + .01, a), eye = normalize(cameraPosition - at), along = normalize(next - at), side = cross(along, eye); float flat_ = length(side); side = flat_ > .05 ? side / flat_ : vec3(1.0, 0.0, 0.0);
        vRun = p * distance(vec3(uFrom.x, 0.0, uFrom.y), vec3(uTo.x, 0.0, uTo.y)) * .42; vUp = side.y * position.y;
        // Leaves the nozzle as a thin jet and opens as it slows down.
        float wide = .20 + 1.15 * (1.0 - exp(-a * 1.5)) + .30 * a; vec4 e = viewMatrix * vec4(at + side * position.y * wide, 1.0); vFar = length(e.xyz); gl_Position = projectionMatrix * e;
      }`,
    fragmentShader: `uniform float uSeed; uniform float uAge; uniform float uStop; varying float vAge; varying float vSide; varying float vRun; varying float vUp; varying float vFar; ${NOISE}
      void main() {
        if (vAge > 1.0) discard; float across = abs(vSide), n = noise(vec2(vRun * 1.1 + uSeed * 9.0, vSide * 1.6 + uSeed)) * .6 + noise(vec2(vRun * 2.9, vSide * 3.4 - vAge * 3.0 + uSeed * 5.0)) * .4;
        float body = 1.0 - smoothstep(.30, 1.0, across + (n - .5) * (.35 + 1.1 * vAge)), torn = smoothstep(vAge * .74 - .14, vAge * .74 + .20, n), alpha = body * torn * .96 * pow(1.0 - vAge, 1.15) * smoothstep(2.0, 12.0, vFar) * (1.0 - smoothstep(260.0, 420.0, vFar));
        vec3 colour = mix(vec3(.50, .53, .56), vec3(.93, .92, .89), clamp(.55 + .42 * vUp + .35 * (n - .5), 0.0, 1.0)); float hot = exp(-vAge * 34.0) * step(uAge, uStop + .05); colour = mix(colour, vec3(2.2, 1.0, .34), hot * .85);
        if (alpha < .008) discard; gl_FragColor = vec4(colour, alpha);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`}));
  const ribbons = Array.from({length: 6}, () => { const material = own(ribbonMaterial.clone()), mesh = new THREE.Mesh(ribbonShape, material); mesh.name = 'missile-smoke'; mesh.frustumCulled = false; mesh.renderOrder = 3; mesh.visible = false; scene.add(mesh); return {mesh, u: material.uniforms, m: null}; });

  function release(visual) { const b = bodies.find(o => o.owner === visual); if (!b) return; b.owner = null; b.g.visible = false; for (const o of visual.g.children) o.visible = true; }
  const launches = new Set();
  /** Called by the game for every missile it draws, once it has placed its own marker. */
  function fly(m, visual, run) {
    const f = flight(m, run.time + idle); let b = bodies.find(o => o.owner === visual);
    if (visual.g.visible && !b && (b = bodies.find(o => !o.owner))) { b.owner = visual; for (const o of visual.g.children) o.visible = false; }
    if (b) { b.g.visible = visual.g.visible; b.g.position.copy(visual.g.position); b.g.quaternion.copy(visual.g.quaternion); }
    if (f.age < 0 || f.age > f.stop + SMOKE_LIFE) return; let r = ribbons.find(o => o.m?.id === m.id);
    if (!r) { if (f.age > f.stop) return; r = ribbons.find(o => !o.m) || ribbons.reduce((x, y) => x.u.uAge.value > y.u.uAge.value ? x : y); r.m = m; r.u.uFrom.value.set(m.fromX, m.fromZ); r.u.uTo.value.set(m.x, m.z); r.u.uLength.value = f.length; r.u.uSeed.value = (m.id * .618) % 1; r.mesh.visible = true; }
    if (!launches.has(m.id) && f.age < .3) { // the launcher disappears in its own smoke for a moment
      launches.add(m.id); const n = Math.hypot(m.x - m.fromX, m.z - m.fromZ) || 1, dx = (m.x - m.fromX) / n, dz = (m.z - m.fromZ) / n; for (let i = 0; i < (high ? 12 : 6); i++) effects._emit(m.fromX - dx * i * .35, 4.4 + Math.random(), m.fromZ - dz * i * .35, -dx * (2 + i * .5) + (Math.random() - .5) * 3, .6 + Math.random() * 1.6, -dz * (2 + i * .5) + (Math.random() - .5) * 3, 1.1, 1.3 + Math.random() * 1.1, 3, .5, 2.6); effects._emit(m.fromX, 5, m.fromZ, 0, 0, 0, 3.4, .20, 0, .9, 6); blast?.launch?.(Math.hypot(run.x - m.fromX, run.z - m.fromZ));
    }
  }

  // ---- Supply ----
  const part = name => support.root.getObjectByName(name), payload = part('support-payload'), plain = ['support-crate', 'support-crate-straps', 'support-canopy', 'support-parachute-cords'].map(part), accent = part('support-crate').material, badge = part('support-kind-badge');
  const shapes = crateGeometry(THREE), woodMaterial = own(new THREE.MeshStandardMaterial({vertexColors: true, roughness: .82, metalness: .04})), paint = own(new THREE.MeshStandardMaterial({vertexColors: true, roughness: .58, metalness: .02, emissiveIntensity: .10})); own(shapes.solid); own(shapes.tint);
  const crate = new THREE.Group(); crate.name = 'supply-crate'; for (const [g, m] of [[shapes.solid, woodMaterial], [shapes.tint, paint]]) { const o = new THREE.Mesh(g, m); o.castShadow = true; crate.add(o); } payload.add(crate);
  const wind = {value: new THREE.Vector2(.5, .2)}, cloth = material => { material.onBeforeCompile = shader => { shader.uniforms.uTime = time; shader.uniforms.uWind = wind; shader.vertexShader = `attribute float aSway; uniform float uTime; uniform vec2 uWind;\n${shader.vertexShader}`.replace('#include <begin_vertex>', `#include <begin_vertex>
      float round_ = atan(position.z, position.x), k = aSway * (.10 * sin(round_ * 5.0 + uTime * 6.3) + .07 * sin(round_ * 9.0 - uTime * 8.7)); transformed.xz *= 1.0 + k * .6; transformed.y += k * 1.1; transformed.xz += uWind * aSway * (.30 + .16 * sin(uTime * 2.1));`); }; material.customProgramCacheKey = () => `cloth-${material.type}`; return material; };
  const white = own(cloth(new THREE.MeshStandardMaterial({color: '#f1ede0', vertexColors: true, side: THREE.DoubleSide, roughness: .92, emissive: '#f1ede0', emissiveIntensity: .16}))), dyed = own(cloth(new THREE.MeshStandardMaterial({vertexColors: true, side: THREE.DoubleSide, roughness: .92, emissiveIntensity: .20}))), cordMaterial = own(cloth(new THREE.LineBasicMaterial({color: '#e9e6d8', transparent: true, opacity: .85})));
  const chute = new THREE.Group(), canopy = new THREE.Group(); chute.name = 'supply-parachute'; for (const [odd, m] of [[0, dyed], [1, white]]) { const o = new THREE.Mesh(own(canopyGeometry(THREE, odd)), m); o.castShadow = true; canopy.add(o); } canopy.add(new THREE.LineSegments(own(cordGeometry(THREE)), cordMaterial)); chute.add(canopy); payload.add(chute);
  const carried = crate.clone(); carried.name = 'supply-carried'; carried.visible = false; scene.add(carried); // the same meshes, swung aboard after a pickup
  const skirtMaterial = own(new THREE.ShaderMaterial({name: 'Crate foam', transparent: true, depthWrite: false, uniforms: Object.assign({}, sea.uniforms, {uAge: {value: 0}, uNow: time}),
    vertexShader: `${waves}\nvarying vec2 vAt; void main() { vec3 p = (modelMatrix * vec4(position, 1.0)).xyz; vAt = position.xz; p.y = uWaterLevel + oceanWave(p.xz).x + .09; vec4 e = viewMatrix * vec4(p, 1.0); gl_Position = projectionMatrix * e; vec4 q = projectionMatrix * vec4(e.xyz * (1.0 - .4 / length(e.xyz)), 1.0); gl_Position.z = q.z / q.w * gl_Position.w; }`,
    fragmentShader: `uniform float uAge; uniform float uNow; varying vec2 vAt; ${NOISE}
      void main() { float d = length(max(abs(vAt) - vec2(1.15, 1.0), 0.0)), n = noise(vAt * 2.1 + uNow * .22) * .6 + noise(vAt * 5.3 - uNow * .3) * .4, rim = (1.0 - smoothstep(.10, 1.5, d + (n - .5) * 1.3)) * smoothstep(.36, .58, n + .22 * (1.0 - smoothstep(0.0, .7, d))); float wave_ = fract(uNow * .42), ring = exp(-pow((d - wave_ * 3.4) / .20, 2.0)) * (1.0 - wave_) * .34 * smoothstep(.25, .6, noise(vAt * 1.3 + 7.0) + .25);
        float a = clamp(rim * .86 + ring, 0.0, .9) * smoothstep(0.0, .35, uAge); if (a < .01) discard; gl_FragColor = vec4(vec3(.95, .99, .99), a);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`}));
  const skirt = new THREE.Mesh(own(new THREE.PlaneGeometry(11, 11, 14, 14).rotateX(-Math.PI / 2)), skirtMaterial); skirt.name = 'crate-foam'; skirt.visible = false; skirt.frustumCulled = false; skirt.renderOrder = 2; scene.add(skirt);

  /** Soft lights in the colour of the crate, from the game's own particle store. */
  function motes(x, y, z, colour) { for (let i = 0; i < (high ? 26 : 14); i++) { const a = i * 2.399963, slot = effects.particles[effects.cursor]; effects._emit(x + Math.cos(a) * 1.6, y + Math.random(), z + Math.sin(a) * 1.6, Math.cos(a) * (1 + Math.random() * 2.4), 3.4 + Math.random() * 4.2, Math.sin(a) * (1 + Math.random() * 2.4), .34 + Math.random() * .26, .8 + Math.random() * .6, 0, .95, -.12, 3.2); slot.r = .25 + colour.r; slot.g = .25 + colour.g; slot.b = .25 + colour.b; } }

  function supply(run) {
    const phase = support.root.visible ? support.root.userData.phase : 'idle', pending = run.supportPending, drop = run.supportDrop, pickup = run.lastSupportPickup, now = run.time;
    for (const o of plain) if (o) o.visible = false; paint.color.copy(accent.color); paint.emissive.copy(accent.color); dyed.color.copy(accent.color); dyed.emissive.copy(accent.color); crate.visible = true; chute.visible = skirt.visible = false;
    const dropKey = drop && `${drop.id}:${drop.spawnedAt}`, pickupKey = pickup && `${pickup.id}:${pickup.at}`;
    if (phase === 'pending' && pending) {
      // Opens with a small overshoot, then swings less and less, so that the crate meets the middle of its ring.
      const fallen = now - pending.at, p = clamp(fallen / (pending.deliverAt - pending.at), 0, 1), open = ease(fallen / .55), puff = 1 + .16 * Math.exp(-fallen * 2.4) * Math.sin(fallen * 9), calm = Math.pow(1 - p, .6); chute.visible = true;
      canopy.scale.set((.22 + .78 * open) * puff, 1.22 - .22 * open * puff, (.22 + .78 * open) * puff); canopy.rotation.set(0, 0, 0); canopy.position.set(0, 0, 0); cordMaterial.opacity = .85;
      const a = Math.sin(fallen * 2.3) * .17 * calm, b = Math.cos(fallen * 1.7) * .12 * calm; payload.rotation.x += b; payload.rotation.z += a; payload.position.x += Math.sin(fallen * 1.15) * 1.0 * calm * (1 - p); chute.rotation.set(-b * .7, 0, -a * .7); wind.value.set(.5 + a * 2, .2 + b * 2);
    } else if (phase === 'drop' && drop) {
      const age = now - drop.spawnedAt, sink = Math.exp(-age * 2.6) * Math.cos(age * 5.2); if (landed !== dropKey) { landed = dropKey; if (age < .5) blast?.splash?.(run, drop.x, drop.z, .42); }
      payload.position.y -= .35 + .62 * sink * Math.exp(-age); skirt.visible = true; skirt.position.set(drop.x, 0, drop.z); skirtMaterial.uniforms.uAge.value = age;
      if (age < 2.6) { // the empty canopy loses its air, tips over and goes under beside the crate
        const q = ease(age / 1.5), under = ease((age - 1.3) / 1.3); chute.visible = true; chute.rotation.set(0, 0, 0); canopy.rotation.set(.25 * q, 0, -1.34 * q); canopy.scale.set(1 - .12 * q, 1 - .72 * q, 1 - .18 * q); canopy.position.set(1.1 * q, -.5 * q - 2.4 * under, 0); cordMaterial.opacity = .85 * (1 - q); wind.value.set(.5 + q, .2);
      }
    } else { landed = null; }
    if (badge) badge.material.depthTest = !(phase === 'drop' && chute.visible); // the falling canopy must not hide what is in the crate
    carried.visible = false;
    if (phase === 'pickup' && pickup) {
      const q = (now - pickup.at) / .62; if (lifted !== pickupKey) { lifted = pickupKey; if (q < .8) { const y = sea.waterAt(pickup.x, pickup.z); motes(pickup.x, y + .6, pickup.z, accent.color); for (let i = 0; i < (high ? 34 : 12); i++) { const a = Math.random() * 6.283; sea.spray.emit({x: pickup.x + Math.cos(a) * 1.3, z: pickup.z + Math.sin(a) * 1.2, y: y + .2, vx: Math.cos(a) * 2.6, vz: Math.sin(a) * 2.6, vy: 2 + Math.random() * 4, life: .6 + Math.random() * .4, size: .5 + Math.random() * .5, grow: .8, drag: .4, fall: 10, mist: i % 3 ? 0 : 1, alpha: .8}); } } }
      if (q < 1) { const e = ease(q); v.set(pickup.x, sea.waterAt(pickup.x, pickup.z) + .7, pickup.z); w.set(0, .7, 3.0); ship.localToWorld(w); carried.visible = true; carried.position.lerpVectors(v, w, e); carried.position.y += Math.sin(q * Math.PI) * 3.4; carried.rotation.set(0, .25 + q * 2.4, Math.sin(q * 9) * .12 * (1 - q)); carried.scale.setScalar(1 - .72 * e); }
    }
  }
  function plainSupply() { if (badge) badge.material.depthTest = true; for (const o of plain) if (o) o.visible = true; crate.visible = chute.visible = skirt.visible = carried.visible = false; }

  return {
    get active() { return active(); }, bodies, ribbons, crate, chute, canopy, skirt, carried, fly, release,
    update(dt, run, state) {
      if (!active()) { for (const b of bodies) if (b.owner) release(b.owner); for (const r of ribbons) { r.m = null; r.mesh.visible = false; } plainSupply(); return; }
      if (run.state === 'lost' || run.state === 'won') idle += dt; else idle = 0; time.value = (run.time + idle) % 600; const now = run.time + idle;
      for (const r of ribbons) if (r.m) { const f = flight(r.m, now); if (f.age > f.stop + SMOKE_LIFE || f.age < 0) { r.m = null; r.mesh.visible = false; } else { r.u.uAge.value = f.age; r.u.uStop.value = f.stop; } }
      supply(run);
      // Everything is drawn unseen for a few frames while the start screen is up, so the first missile does not stall the game.
      if (warm > 0) { warm--; const on = warm > 0; for (const r of ribbons.slice(0, 1)) if (!r.m) { r.mesh.visible = on; r.u.uAge.value = 99; } if (!bodies[0].owner) { bodies[0].g.visible = on; bodies[0].g.position.set(0, -60, 0); } if (!skirt.visible) { skirt.visible = on; skirt.position.set(0, 0, 400); } if (!carried.visible) { carried.visible = on; carried.position.set(0, -60, 0); } }
    },
    reset() { for (const b of bodies) if (b.owner) release(b.owner); for (const r of ribbons) { r.m = null; r.mesh.visible = false; } launches.clear(); landed = lifted = null; idle = 0; skirt.visible = carried.visible = chute.visible = false; },
    dispose() { this.reset(); plainSupply(); for (const b of bodies) scene.remove(b.g); for (const r of ribbons) scene.remove(r.mesh); payload.remove(crate, chute); scene.remove(carried, skirt); for (const o of owned) o.dispose(); }
  };
}
