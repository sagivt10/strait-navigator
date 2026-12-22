/**
 * Hero scene: sea surface, wake, harbour, launchers and captain scale that go
 * with the cinematic coastline, and is switched with it (C key on localhost).
 *
 * Purely cosmetic. It reads the run's position, heading and speed; it never
 * writes to a run, and has no input, storage or network access. The locked
 * ocean module is not edited: its public mesh is given another material that
 * shares its uniforms and its exact wave displacement, so the hull still rides
 * the same water. Original objects are hidden, never removed.
 */
import {createLandform} from './coastline.js';

/** The original captain is as tall as the cabin and mast together. */
export const CAPTAIN_FACTOR = .62;
/** Water around the original hull: half beam, bow, bow taper, stern; wake arms and propeller wash; where the wake starts. */
const HULL_FOAM = Object.freeze({foam: [2.35, 6.5, 4.6, 3.5], wake: [3.3, 1.25], stern: 5.6, deck: 0});
const WAKE_LIFE = 9, WAKE_STEP = .075, WAKE_SAMPLES = 128, WAKE_COLUMNS = 17;
const BANK_START = 300, BANK_LENGTH = 2600, BANK_TEXELS = 512;

const clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, x));
const smooth = (lo, hi, x) => { const t = clamp((x - lo) / (hi - lo), 0, 1); return t * t * (3 - 2 * t); };
function randomStream(seed) {
  let s = seed >>> 0;
  return () => { s = (s + 0x6D2B79F5) >>> 0; let t = Math.imul(s ^ (s >>> 15), s | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

// ---- Textures ----------------------------------------------------------------
/** Tileable sea detail. RG wavelet slope, B foam lace (bright bubble walls), A patches. */
function createSeaTexture(THREE, size) {
  const random = randomStream(9041), slopeX = new Float32Array(size * size), slopeY = new Float32Array(size * size), data = new Uint8Array(size * size * 4);
  for (let w = 0; w < 34; w++) {
    const angle = 1.05 + (random() - .5) * 2.5, k = 2 + Math.pow(random(), 1.5) * 22, kx = Math.round(Math.cos(angle) * k), ky = Math.round(Math.sin(angle) * k);
    const length = Math.hypot(kx, ky); if (!length) continue;
    const phase = random() * 6.283, gain = Math.pow(length, -.42) / length;
    for (let y = 0, i = 0; y < size; y++) for (let x = 0; x < size; x++, i++) { const c = gain * Math.cos(6.28318 * (kx * x + ky * y) / size + phase); slopeX[i] += kx * c; slopeY[i] += ky * c; }
  }
  const layer = cells => {
    const px = [], py = []; for (let i = 0; i < cells * cells; i++) { px.push(random()); py.push(random()); }
    return (u, v) => {
      const x = u * cells, y = v * cells, cx = Math.floor(x), cy = Math.floor(y); let a = 9, b = 9;
      for (let j = -1; j < 2; j++) for (let i = -1; i < 2; i++) { const k = ((cy + j + cells) % cells) * cells + (cx + i + cells) % cells, d = Math.hypot(cx + i + px[k] - x, cy + j + py[k] - y); if (d < a) { b = a; a = d; } else if (d < b) b = d; }
      return 1 - smooth(0, .42, b - a);
    };
  };
  const broad = layer(7), fine = layer(19), patch = [];
  for (let i = 0; i < 12; i++) patch.push([1 + Math.floor(random() * 4), Math.floor(random() * 7) - 3, random() * 6.283]);
  for (let y = 0, i = 0; y < size; y++) for (let x = 0; x < size; x++, i++) {
    const u = x / size, v = y / size; let p = 0; for (const [a, b, c] of patch) p += Math.sin(6.28318 * (a * u + b * v) + c); p = .5 + p / 9;
    const wu = (u + .018 * Math.sin(6.28318 * (2 * v + u)) + 1) % 1, wv = (v + .018 * Math.sin(6.28318 * (2 * u - v)) + 1) % 1;
    data[i * 4] = 255 * clamp(.5 + slopeX[i] * .16, 0, 1); data[i * 4 + 1] = 255 * clamp(.5 + slopeY[i] * .16, 0, 1);
    data[i * 4 + 2] = 255 * clamp(.58 * broad(wu, wv) + .42 * fine(wu, wv) + .12 * (p - .5), 0, 1); data[i * 4 + 3] = 255 * clamp(p, 0, 1);
  }
  const texture = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping; texture.magFilter = THREE.LinearFilter; texture.minFilter = THREE.LinearMipmapLinearFilter; texture.generateMipmaps = true; texture.anisotropy = 8; texture.needsUpdate = true;
  return texture;
}
/** Where each bank stands and how high it rises, so the water can mirror it. */
function createBankTexture(THREE, {channelAt, courseLength, zones}) {
  const land = createLandform({channelAt, courseLength, zones}), data = new Uint16Array(BANK_TEXELS * 2 * 4), half = THREE.DataUtils.toHalfFloat;
  [-1, 1].forEach((side, row) => {
    for (let i = 0; i < BANK_TEXELS; i++) {
      const z = BANK_START - BANK_LENGTH * (i + .5) / BANK_TEXELS; let near = 0, far = 0;
      for (const v of [8, 16, 26, 38]) near = Math.max(near, land.height(side, z, v)); for (const v of [70, 100, 130]) far = Math.max(far, land.height(side, z, v));
      data.set([channelAt(z).center + side * land.shoreline(side, z), near, far, side > 0 ? .55 + .3 * Math.sin(z / 37) : .1 + .08 * Math.sin(z / 43)].map(half), (row * BANK_TEXELS + i) * 4);
    }
  });
  const texture = new THREE.DataTexture(data, BANK_TEXELS, 2, THREE.RGBAFormat, THREE.HalfFloatType);
  texture.magFilter = texture.minFilter = THREE.LinearFilter; texture.needsUpdate = true; return texture;
}

// ---- Sea shaders -------------------------------------------------------------
/** Breaking crests of the dynamic sea: patches that ride the main swell, then trail off behind it. */
const CRESTS = /* glsl */`float breaking = texture2D(uSea, (p - uTime * vec2(1.6, 5.2)) / 83.0).a * .6 + texture2D(uSea, (q - uTime * vec2(2.4, 3.1)) / 41.0).a * .4;
    vec2 lip = seaCrests(p); float ready = smoothstep(.85, 1.75, wave.x * .55 + (breaking - .5) * 3.0 + (storm - 1.0) * .9) * (1.0 - .5 * rough);
    float curl0 = lip.x * ready, trail = lip.y * ready * .46, lacework = texture2D(uSea, p / 7.3 + uTime * vec2(.01, .03)).b, grain0 = texture2D(uSea, q / 2.3).b, torn = texture2D(uSea, p / vec2(17.0, 9.0) - uTime * vec2(.02, .05)).b, bubbles = .28 * lacework + .30 * grain0 + .22 * torn + .20 * texture2D(uSea, p / 1.21).b + .02;
    float froth = max(smoothstep(.52, 1.0, curl0 * .86 + bubbles * .62), smoothstep(1.0 - trail, 1.35 - trail * .6, bubbles + .16) * .7 * smoothstep(.03, .2, trail));
    color = mix(color, vec3(.08,.29,.28), clamp(curl0 + trail, 0.0, 1.0) * .42);
    color = mix(color, vec3(.80,.85,.83) * (.82 + .24 * grain0), clamp(froth, 0.0, 1.0) * .92);
    `;
const SEA_AIR = /* glsl */`
  vec3 skyGlow(vec3 d) {
    float h = max(d.y, 0.0), s = max(dot(d, uSun), 0.0);
    return mix(vec3(.53,.67,.72), vec3(.12,.31,.48), pow(h, .48)) + vec3(.48,.25,.09) * pow(s, 14.0) * (1.0 - h * .45);
  }
  vec3 seaHaze(vec3 color, vec3 world) {
    vec3 ray = world - cameraPosition; float d = length(ray);
    return mix(color, skyGlow(vec3(ray.x, 0.0, ray.z) / d) * .93, 1.0 - exp(-d * .00105));
  }
`;
/** waves: GLSL from sea-state.js for the dynamic sea; empty for the original waves. */
export const seaFragment = (waves = '') => /* glsl */`
  ${waves ? waves + 'uniform float uImpact; ' : 'uniform float uTime; '}uniform vec3 uSun; uniform vec4 uShip; uniform vec4 uHull; uniform sampler2D uSea; uniform sampler2D uBanks;
  varying vec3 vWorld; varying vec2 vSlope; varying float vHeight;
  #include <common>
  ${SEA_AIR}
  #ifdef LOW_DECK
  uniform float uDeck; uniform vec3 uFloat;
  #endif
  vec4 bankAt(float side, float z) { return texture2D(uBanks, vec2((${BANK_START}.0 - z) / ${BANK_LENGTH}.0, side < 0.0 ? .25 : .75)); }
  void main() {
    vec2 p = vWorld.xz; vec3 toEye = cameraPosition - vWorld; float d = length(toEye); vec3 eye = toEye / d;
    // Three drifting wavelet scales; mipmaps retire each one before it can alias.
    vec2 q = vec2(.8 * p.x - .6 * p.y, .6 * p.x + .8 * p.y);
    vec2 a = texture2D(uSea, p / 31.0 + uTime * vec2(-.011, .017)).rg - .5;
    vec2 b = texture2D(uSea, q / 12.5 + uTime * vec2(.021, .026)).rg - .5; b = vec2(.8 * b.x + .6 * b.y, -.6 * b.x + .8 * b.y);
    vec2 c = texture2D(uSea, p / 4.7 + uTime * vec2(-.058, .049)).rg - .5;
    float patches = texture2D(uSea, p / 173.0 + uTime * vec2(.0012, -.0009)).a, gust = .62 + .7 * patches;
    ${waves ? `float footprint = max(length(dFdx(p)), length(dFdy(p))), storm = uPower * seaExposure(p.y);
    vec3 wave = seaPixel(p, footprint); vec2 vSlopeNow = wave.yz; float lift = clamp(wave.x * .85 + .55, 0.0, 2.4); gust *= .72 + .34 * storm;` : `vec2 vSlopeNow = vSlope; float lift = clamp(vHeight * 1.9 + .28, 0.0, 1.0);`}
    vec2 slope = vSlopeNow * 1.15 + (a * .17 + b * .21 + c * .15) * gust;
    float rough = smoothstep(25.0, 420.0, d);
    vec3 n = normalize(vec3(-slope.x, 1.0, -slope.y));
    float ndv = max(dot(n, eye), 0.0);
    float fresnel = .02 + .98 * pow(1.0 - clamp(ndv + .10 * rough, 0.0, 1.0), 5.0);
    vec3 r = reflect(-eye, n); r.y = abs(r.y) + .015 + .07 * rough; r = normalize(r);
    vec3 mirrored = skyGlow(r) * .92;

    // Cliffs stand in the water: follow the reflected ray to the bank it meets.
    float side = r.x < 0.0 ? -1.0 : 1.0, rx = side * max(abs(r.x), .02);
    vec4 bank = bankAt(side, p.y); float t = clamp((bank.x - p.x) / rx, 0.0, 700.0);
    bank = bankAt(side, p.y + r.z * t); t = clamp((bank.x - p.x) / rx, 0.0, 900.0);
    float wall = r.y * t, hill = r.y * (t + 90.0 / abs(rx)), soft = 2.5 + t * .045;
    float strata = .86 + .2 * sin(wall * .85 + (p.y + r.z * t) * .045) + .08 * sin(wall * 2.3);
    vec3 rock = mix(vec3(.135,.112,.094), vec3(.47,.335,.22), bank.w) * strata;
    float cliff = 1.0 - smoothstep(bank.y - soft, bank.y + soft, wall), ridge = (1.0 - smoothstep(bank.z - 2.0 * soft, bank.z + 2.0 * soft, hill)) * .8;
    mirrored = mix(mirrored, mix(rock, skyGlow(vec3(r.x, 0.0, r.z)), 1.0 - exp(-(t + 60.0 * (1.0 - cliff)) * .0016)), max(cliff, ridge) * .9 * smoothstep(.03, .42, abs(r.x) / max(length(r.xz), .001)));

    // Clear Gulf water: deep teal in the fairway, turquoise over the shelf.
    float shelf = min(p.x - bankAt(-1.0, p.y).x, bankAt(1.0, p.y).x - p.x), shallow = exp(-max(shelf, 0.0) / 10.0);
    vec3 body = mix(vec3(.006,.052,.070), vec3(.010,.098,.108), patches);
    body = mix(body, vec3(.050,.235,.205), shallow * .85);
    float through = pow(max(dot(normalize(vec3(-eye.x, 0.0, -eye.z)), normalize(vec3(uSun.x, 0.0, uSun.z))), 0.0), 3.0);
    body += vec3(.010,.062,.054) * lift * (.35 + through);
    vec3 color = mix(body, mirrored, clamp(fresnel, 0.0, .94));

    // Sun road: crisp sparks nearby, a broad warm path far away.
    float s = max(dot(reflect(-eye, n), uSun), 0.0);
    color += vec3(1.0,.66,.33) * (pow(s, mix(1300.0, 130.0, rough)) * mix(3.6, .95, rough) + pow(s, 70.0) * .22);

    ${waves ? `// The side of a wave that leans towards the viewer is darker than its back.
    color *= clamp(1.0 + dot(wave.yz, normalize(eye.xz)) * 2.6, .45, 1.5);
    ${CRESTS}` : ''}// Water pushed aside by the hull. Heading zero faces -Z.
    float shadow = 0.0; vec2 delta = p - uShip.xy; float speedFoam = smoothstep(.6, 9.0, abs(uShip.w));
    if (dot(delta, delta) < 130.0) {
      float across = dot(delta, vec2(cos(uShip.z), -sin(uShip.z))), aft = dot(delta, vec2(sin(uShip.z), cos(uShip.z)));
      // Beam follows the bow's taper so foam hugs the plating.
      float beam = uHull.x * sqrt(clamp((aft + uHull.y) / uHull.z, 0.0, 1.0)), gap = abs(across) - beam, along = smoothstep(-uHull.y - .9, -uHull.y + .9, aft) * (1.0 - smoothstep(uHull.w, uHull.w + 4.0, aft));
      #ifdef LOW_DECK
        // A low working deck: waves pass around the hull, never through the planking.
        // Only water above the hull's own waterline goes, so nothing opens up under a lifted keel.
        if (gap < -.12 && aft > -3.5 && aft < uDeck && vWorld.y > uFloat.x - aft * uFloat.y + across * uFloat.z - .18) discard;
        // The hull and deckhouse stand between the low sun and this water.
        vec2 sunward = uSun.xz / max(uSun.y, .12);
        for (int i = 0; i < 4; i++) {
          float h = .2 + float(i) * .6, soft = .35 + .3 * float(i); vec2 q = delta + sunward * h;
          float qx = abs(dot(q, vec2(cos(uShip.z), -sin(uShip.z)))), qz = dot(q, vec2(sin(uShip.z), cos(uShip.z)));
          float wide = i < 2 ? uHull.x * sqrt(clamp((qz + uHull.y) / uHull.z, 0.0, 1.0)) : 1.0, fore = i < 2 ? -6.4 : -2.6, back = i < 2 ? 6.8 : 3.0;
          shadow = max(shadow, (1.0 - smoothstep(wide - soft, wide + soft, qx)) * smoothstep(fore - soft, fore + soft, qz) * (1.0 - smoothstep(back - soft, back + soft, qz)) * (1.0 - .17 * float(i)));
        }
      #endif
      float shade = (1.0 - smoothstep(0.0, 1.9, gap)) * along; color *= 1.0 - .42 * shade;
      float curl = exp(-pow((gap - .22 - .09 * max(aft + 5.0, 0.0)) / (.30 + .05 * max(aft + 5.0, 0.0)), 2.0)) * along;
      #ifdef LOW_DECK
        // A fine, long hull: solid only at the stem, breaking into lace on its way aft.
        curl *= mix(1.0, .56, smoothstep(-4.5, 2.0, aft)) * (1.0 - .35 * smoothstep(.5, 1.6, gap));
      #endif
      float churn = ${waves ? '.30 * texture2D(uSea, p / 3.1 + uTime * vec2(.05, -.04)).b + .36 * texture2D(uSea, q / 1.4 - uTime * vec2(.07, .03)).b + .34 * texture2D(uSea, p / 7.7).b + .10' : 'texture2D(uSea, p / 3.1 + uTime * vec2(.05, -.04)).b'}, cover = clamp(curl * speedFoam * 1.05 + .20 * shade${waves ? ' + uImpact * along * exp(-max(gap, 0.0) / (1.1 + 2.2 * uImpact)) * smoothstep(3.0, -4.0, aft)' : ''}, 0.0, 1.0);
      color = mix(color, vec3(.80,.86,.85), smoothstep(1.0 - cover, 1.22 - cover * .8, churn + .12) * smoothstep(.12, .45, cover) * .92);
      color *= 1.0 - .36 * shadow;
    }
    gl_FragColor = vec4(seaHaze(color, vWorld), 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;
export const wakeVertex = (waves, dynamic = false) => /* glsl */`
  ${waves}
  ${dynamic ? 'attribute float aChurn; varying vec2 vSea;' : ''}
  attribute vec4 aWake; // metres across, birth time, speed, distance run
  varying vec4 vWake; varying vec3 vWorld;
  void main() {
    vec3 p = position; p.y = uWaterLevel + oceanWave(p.xz).x + .05;
    ${dynamic ? 'vec3 w = oceanWave(p.xz); vSea = vec2(w.x, aChurn);' : ''}
    vWorld = p; vWake = aWake; gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
  }
`;
export const wakeFragment = (dynamic = false) => /* glsl */`
  ${dynamic ? 'varying vec2 vSea;' : ''}
  uniform float uTime; uniform vec3 uSun; uniform vec2 uWakeHull; uniform sampler2D uSea; varying vec4 vWake; varying vec3 vWorld;
  #include <common>
  ${SEA_AIR}
  void main() {
    float x = abs(vWake.x), age = max(uTime - vWake.y, 0.0), power = smoothstep(1.0, 11.0, vWake.z); vec2 p = vWorld.xz;
    float end = 1.0 - smoothstep(${WAKE_LIFE}.0 * .62, ${WAKE_LIFE}.0 * .97, age);
    float lace = texture2D(uSea, p / 5.3 + vec2(uTime * .006, 0.0)).b, fine = texture2D(uSea, p.yx / 2.1).b, patches = texture2D(uSea, p / 29.0).a;
    // Propeller wash: solid at the transom, then bubble lace that opens and fades.
    float width = uWakeHull.y + 1.05 * sqrt(age) + .7 * (patches - .5) * min(age, 2.0), wash = exp(-pow(x / width, 2.6));
    float cover = wash * (.74 * exp(-age / .8) + .56 * exp(-age / 3.6)) * (.82 + .5 * (patches - .35));
    // Bow wave arms with feathered crests trailing off their outer edge.
    float arm = uWakeHull.x + age * (.50 + vWake.z * .105), spread = .55 + age * .20, off = x - arm;
    float feather = .55 + .45 * sin(vWake.w * 1.45 - x * 1.9 + patches * 4.0), crest = exp(-pow(off / spread, 2.0)) * exp(-age / 2.7);
    cover = max(cover, crest * (.45 + .55 * feather) * .92) * power * end;
    ${dynamic ? `// Torn open on the backs of waves, gathered in the hollows, thickened where the hull landed.
    cover = clamp(cover * (1.0 - .30 * clamp(vSea.x, -1.0, 1.0)) + vSea.y * wash * .55 * exp(-age / 3.2) * end, 0.0, 1.0);` : ''}
    float web = ${dynamic ? '.34 * lace + .36 * fine + .30 * texture2D(uSea, p / 1.17 + .3).b + .06' : 'mix(lace, max(lace, fine), .55)'}, foam = smoothstep(1.0 - cover, 1.42 - cover * .62, web + .12 * cover) * smoothstep(.04, .25, cover);
    // Aerated water under the foam, and the swell of the arms catching the sky.
    float air = wash * exp(-age / 3.4) * power * end * .50, swell = exp(-pow(off / (spread * 2.4), 2.0)) * exp(-age / 4.0) * power * end * sin(off / spread * 1.5 + .4) * ${dynamic ? '.12' : '.26'};
    float alpha = clamp(foam * .94 + (1.0 - foam) * max(air, abs(swell)), 0.0, .95);
    if (alpha < .01) discard;
    vec3 under = mix(swell > 0.0 ? vec3(.40,.50,.52) : vec3(.008,.055,.066), vec3(.07,.30,.29), clamp(air / max(air + abs(swell), .001), 0.0, 1.0));
    vec3 color = mix(under, mix(vec3(.42,.56,.57), vec3(.84,.87,.84), smoothstep(.15, .9, web) * (.75 + .25 * lace)), foam / max(foam + (1.0 - foam) * max(air, abs(swell)), .001));
    gl_FragColor = vec4(seaHaze(color, vWorld), alpha);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

// ---- Modelling ---------------------------------------------------------------
/** Merges tinted primitives into one geometry, so a whole harbour is one draw. */
function createBuilder(THREE) {
  const position = [], normal = [], uv = [], color = [], index = [], tint = new THREE.Color(), v = new THREE.Vector3(), n = new THREE.Vector3(), place = new THREE.Object3D(), solids = [];
  const api = {
    solids,
    /** ground: height at which the shape meets a surface; darkened there as contact shade. */
    add(geometry, {x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1, c = '#fff', ground = null, flip = false}) {
      place.position.set(x, y, z); place.rotation.set(rx, ry, rz); place.scale.set(sx, sy, sz); place.updateMatrix(); tint.set(c);
      const nm = new THREE.Matrix3().getNormalMatrix(place.matrix), P = geometry.attributes.position, N = geometry.attributes.normal, base = position.length / 3;
      for (const way of flip ? [1, -1] : [1]) for (let i = 0; i < P.count; i++) {
        v.fromBufferAttribute(P, i).applyMatrix4(place.matrix); n.fromBufferAttribute(N, i).applyMatrix3(nm).normalize().multiplyScalar(way);
        position.push(v.x, v.y, v.z); normal.push(n.x, n.y, n.z);
        const ax = Math.abs(n.x), ay = Math.abs(n.y), az = Math.abs(n.z);
        if (ay > ax && ay > az) uv.push(v.x / 7, v.z / 7); else if (ax > az) uv.push(v.z / 7, v.y / 7); else uv.push(v.x / 7, v.y / 7);
        const shade = ground === null ? 1 : .66 + .34 * smooth(0, 3.2, v.y - ground); color.push(tint.r * shade, tint.g * shade, tint.b * shade);
      }
      const src = geometry.index ? geometry.index.array : Array.from({length: P.count}, (_, i) => i);
      for (const i of src) index.push(base + i);
      if (flip) for (let i = 0; i < src.length; i += 3) index.push(base + P.count + src[i], base + P.count + src[i + 2], base + P.count + src[i + 1]);
      geometry.dispose(); return api;
    },
    box(x, y, z, w, h, d, c, o = {}) { if (o.cast) solids.push([x - w / 2, y - h / 2, z - d / 2, x + w / 2, y + h / 2, z + d / 2]); return api.add(new THREE.BoxGeometry(w, h, d), {x, y, z, c, ...o}); },
    cyl(x, y, z, top, bottom, h, c, o = {}) { const r = Math.max(top, bottom) * .8; if (o.cast) solids.push([x - r, y - h / 2, z - r, x + r, y + h / 2, z + r]); return api.add(new THREE.CylinderGeometry(top, bottom, h, o.sides ?? 12, 1, !!o.open), {x, y, z, c, ...o}); },
    ball(x, y, z, r, c, o = {}) { return api.add(new THREE.SphereGeometry(r, o.sides ?? 12, o.rows ?? 8), {x, y, z, c, ...o}); },
    /** Straight member between two points: rails, booms, rigging. */
    bar(a, b, r, c) { const from = new THREE.Vector3(...a), along = new THREE.Vector3(...b).sub(from), q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), along.clone().normalize()), e = new THREE.Euler().setFromQuaternion(q), mid = from.addScaledVector(along, .5);
      return api.add(new THREE.CylinderGeometry(r, r, along.length(), 5), {x: mid.x, y: mid.y, z: mid.z, rx: e.x, ry: e.y, rz: e.z, c}); },
    build() {
      const geometry = new THREE.BufferGeometry();
      for (const [name, data, size] of [['position', position, 3], ['normal', normal, 3], ['uv', uv, 2], ['color', color, 3]]) geometry.setAttribute(name, new THREE.Float32BufferAttribute(data, size));
      geometry.setIndex(index); geometry.computeBoundingSphere(); geometry.computeBoundingBox(); return geometry;
    }};
  return api;
}
/** Rectangular grid from a point function, for hulls, awnings and leaves. */
function gridGeometry(THREE, columns, rows, at) {
  const position = [], index = [];
  for (let i = 0; i < columns; i++) for (let j = 0; j < rows; j++) position.push(...at(i / (columns - 1), j / (rows - 1)));
  for (let i = 0; i < columns - 1; i++) for (let j = 0; j < rows - 1; j++) { const a = i * rows + j, b = a + rows; index.push(a, b, a + 1, b, b + 1, a + 1); }
  const geometry = new THREE.BufferGeometry(); geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3)); geometry.setIndex(index); geometry.computeVertexNormals(); return geometry;
}
/** Weathered plaster and stone: tonal only, multiplied by vertex colour. */
function createWearTexture(THREE, size = 128) {
  const random = randomStream(553), data = new Uint8Array(size * size * 4), waves = Array.from({length: 46}, () => { const k = 1 + Math.pow(random(), 1.8) * 26; return [Math.round((random() - .5) * 2 * k), Math.round((random() - .5) * k * 1.1), random() * 6.283, 1 / Math.sqrt(k)]; });
  for (let y = 0, i = 0; y < size; y++) for (let x = 0; x < size; x++, i++) {
    let s = 0; for (const [a, b, c, g] of waves) s += g * Math.sin(6.28318 * (a * x + b * y) / size + c);
    const tone = 255 * clamp(.89 + s * .012 + (random() - .5) * .05, .6, 1); data.set([tone, tone * .99, tone * .97, 255], i * 4);
  }
  const texture = new THREE.DataTexture(data, size, size, THREE.RGBAFormat); texture.colorSpace = THREE.SRGBColorSpace; texture.wrapS = texture.wrapT = THREE.RepeatWrapping; texture.magFilter = THREE.LinearFilter; texture.minFilter = THREE.LinearMipmapLinearFilter; texture.generateMipmaps = true; texture.anisotropy = 4; texture.needsUpdate = true; return texture;
}

const PLASTER = ['#f2c9a2', '#e4b08a', '#f7d8b8', '#d99f78', '#ecbf9c'], STONE = '#c9a678', STONE_DARK = '#a0805a', TIMBER = '#6d4e34', TIMBER_DARK = '#45311f', IRON = '#2c3335', SHADOW = '#2a231d', LAMP = '#ffd08a';
const QUAY = {x0: 8, x1: 86, z0: -75, z1: -37, top: 1.95}, PIER = {x0: 13, x1: 31, z0: -48, z1: 12.5, top: 1.875};

/** Everything is in the original harbour group's coordinates, same quay edges and bollards. */
function modelHarbour(THREE, high, {without = {}, solids = []} = {}) {
  const b = createBuilder(THREE), glow = createBuilder(THREE), lights = [], random = randomStream(6207);
  const lamp = (x, y, z, size) => { lights.push([x, y, z, size]); };
  const windowAt = (x, y, z, w, h, lit) => { b.box(x, y, z, w + .34, h + .34, .16, STONE_DARK); (lit ? glow : b).box(x, y, z + .06, w, h, .12, lit ? LAMP : SHADOW); b.box(x, y, z + .13, .07, h, .05, TIMBER_DARK).box(x, y, z + .13, w, .07, .05, TIMBER_DARK); };
  const arch = (x, y, z, w, h, c, lit) => { (lit ? glow : b).box(x, y + h / 2, z, w, h, .14, c).add(new THREE.CircleGeometry(w / 2, 14, 0, Math.PI), {x, y: y + h, z: z + .07, c}); };
  const crown = (x, y, z, w, d, c) => { for (let i = 0, n = Math.max(2, Math.round(w / 1.25)); i <= n; i++) for (const s of [-1, 1]) b.box(x - w / 2 + w * i / n, y + .35, z + s * d / 2, .62, .7, .34, c); for (let i = 1, n = Math.max(2, Math.round(d / 1.25)); i < n; i++) for (const s of [-1, 1]) b.box(x + s * w / 2, y + .35, z - d / 2 + d * i / n, .34, .7, .62, c); };

  // Quay: battered masonry courses under a pale coping. Its top is the painted deck.
  const qw = QUAY.x1 - QUAY.x0, qd = QUAY.z1 - QUAY.z0, qx = (QUAY.x0 + QUAY.x1) / 2, qz = (QUAY.z0 + QUAY.z1) / 2;
  b.box(qx, -1.6, qz, qw - .5, 6, qd - .5, STONE_DARK);
  for (let row = 0; row < 3; row++) for (let x = QUAY.x0, k = 0; x < QUAY.x1 - .4; k++) { const w = Math.min(QUAY.x1 - x, 1.5 + random() * 1.7), tone = new THREE.Color(STONE).multiplyScalar((.68 + random() * .3) * (.62 + .19 * row)); b.box(x + w / 2, -.55 + row * .78, QUAY.z1 - .12, w - .06, .73, .5, tone); x += w; }
  for (let row = 0; row < 3; row++) for (let z = QUAY.z0; z < QUAY.z1 - .4;) { const w = Math.min(QUAY.z1 - z, 1.6 + random() * 1.8), tone = new THREE.Color(STONE).multiplyScalar((.68 + random() * .3) * (.62 + .19 * row)); b.box(QUAY.x0 + .12, -.55 + row * .78, z + w / 2, .5, .73, w - .06, tone); z += w; }
  b.box(qx, 1.8, QUAY.z1 + .05, qw + .5, .34, .9, '#c9b797').box(QUAY.x0 - .05, 1.8, qz, .9, .34, qd + .5, '#c9b797');

  // Timber pier on piles, open underneath.
  const pw = PIER.x1 - PIER.x0, px = (PIER.x0 + PIER.x1) / 2;
  b.box(px, 1.5, (PIER.z0 + PIER.z1) / 2, pw - .3, .5, PIER.z1 - PIER.z0 - .3, TIMBER_DARK);
  for (const x of [PIER.x0 + .12, PIER.x1 - .12]) b.box(x, 1.55, (PIER.z0 + PIER.z1) / 2, .36, .72, PIER.z1 - PIER.z0, TIMBER);
  b.box(px, 1.55, PIER.z1 - .12, pw, .72, .36, TIMBER);
  for (let z = QUAY.z1 + 3; z <= PIER.z1; z += 4.45) { for (const x of [PIER.x0 + .5, 19, 25, PIER.x1 - .5]) b.cyl(x, -.6, z, .34, .42, 4.2, x === PIER.x0 + .5 ? TIMBER : TIMBER_DARK, {sides: 9}); b.box(px, .95, z, pw - .6, .34, .34, TIMBER_DARK); }
  for (const z of [-5, -17, -29, -41]) { b.cyl(14.7, 2.3, z, .26, .34, .85, IRON).cyl(14.7, 2.72, z, .44, .40, .16, IRON); b.cyl(12.8, .85, z + 1.2, .46, .46, 2, '#1c2022', {rz: .05}); for (const dz of [-3.2, 4.4]) b.add(new THREE.TorusGeometry(.52, .2, 7, 14), {x: 12.8, y: .95, z: z + dz, ry: Math.PI / 2, c: '#24282a'}); }
  for (let z = -44; z <= 11; z += 5.5) b.cyl(30.5, 2.55, z, .1, .12, 1.4, TIMBER, {sides: 7});
  for (const y of [2.55, 3.1]) b.bar([30.5, y, -44], [30.5, y, 11], .035, '#b7a37e');
  // Working clutter, all on the far half so the berth edge stays readable.
  for (const [x, z, s, r] of [[28.2, 6, 1.3, .2], [27.1, 4.4, 1.0, .7], [28.4, 4.2, .9, .1], [28, -20, 1.4, .1], [28.3, -21.8, 1.1, .5], [26.6, -20.6, .9, .9]]) { b.box(x, PIER.top + s / 2, z, s, s, s, '#94703f', {ry: r, ground: PIER.top, cast: true}); for (const e of [-.42, .42]) b.box(x, PIER.top + s / 2 + e * s, z, s * 1.04, s * .1, s * 1.04, TIMBER, {ry: r}); }
  for (const [x, z] of [[28.6, -8], [27.7, -8.5], [28.4, -9.2], [28.7, 8.2]]) b.cyl(x, PIER.top + .6, z, .42, .42, 1.2, x > 28.5 ? '#47615f' : '#8a4a2c', {cast: true}).cyl(x, PIER.top + .9, z, .45, .45, .07, IRON);
  for (const [x, z] of [[16.2, -11], [16.4, -23]]) for (let i = 0; i < 3; i++) b.add(new THREE.TorusGeometry(.62 - i * .12, .09, 6, 18), {x, y: PIER.top + .08 + i * .12, z, rx: Math.PI / 2, c: '#c2ad84'});

  // Customs house behind the original HARBOR 01 sign.
  const cream = '#f6cfaa', floor = QUAY.top;
  b.box(42, floor + 4.6, -59.5, 23, 9.2, 18, cream, {ground: floor, cast: true}).box(42, floor + 9.35, -59.5, 24, .5, 19, '#b99b70'); crown(42, floor + 9.6, -59.5, 23.4, 18.4, cream);
  b.box(42, 12.15, -50.0, 14, 4.4, 1.6, cream, {cast: true}).box(42, 14.45, -50.0, 14.8, .34, 2.1, '#b99b70').box(42, 12.4, -49.0, 12.7, 3.5, .22, TIMBER_DARK);
  for (let i = 0; i < 5; i++) { const x = 33.2 + i * 4.4; if (i !== 2) arch(x, floor, -50.42, 2.5, 3.0, i % 2 ? SHADOW : '#3d2a1b'); b.box(x - 2.2, floor + 2.4, -50.3, .55, 4.8, .5, '#e2bd86', {ground: floor}); if (Math.abs(x - 42) > 7.2) windowAt(x, floor + 6.9, -50.45, 1.15, 1.7, true); }
  b.box(55.2, floor + 2.4, -50.3, .55, 4.8, .5, '#e2bd86', {ground: floor}).box(42, floor + 5.05, -50.2, 23.4, .3, .75, '#b99b70');
  arch(42, floor, -50.40, 3.5, 3.4, TIMBER_DARK); for (const s of [-1, 1]) { b.box(42 + s * .86, floor + 1.7, -50.28, 1.6, 3.3, .1, TIMBER); for (let y = .6; y < 3.2; y += .62) for (const e of [-.45, 0, .45]) b.ball(42 + s * .86 + e, floor + y, -50.2, .06, '#a38a55', {sides: 5, rows: 4}); lamp(42 + s * 2.6, floor + 3.6, -49.9, 2.6); glow.ball(42 + s * 2.6, floor + 3.6, -49.95, .19, LAMP); }
  for (const z of [-65, -60, -55]) { b.box(30.42, floor + 6.6, z, .16, 2.0, 1.5, STONE_DARK); glow.box(30.36, floor + 6.6, z, .12, 1.7, 1.2, LAMP); b.box(30.42, floor + 2.2, z, .16, 2.5, 1.6, SHADOW); }

  // Old town packed along the back of the quay.
  const houses = [[13, -70, 8, 8.5, 7.5], [20.5, -69, 6.5, 6.2, 9], [26.6, -71, 5, 9.6, 6.5], [58.6, -69, 7.5, 7.4, 10], [66, -70.5, 6.5, 10.4, 7.5], [72.8, -69, 7, 6.4, 9], [80.6, -70, 8.4, 8.8, 8]];
  if (!without.houses) houses.forEach(([x, z, w, h, d], k) => {
    const c = PLASTER[k % PLASTER.length], front = z + d / 2 + .02; b.box(x, floor + h / 2, z, w, h, d, c, {ground: floor, cast: true}).box(x, floor + h + .05, z, w + .3, .24, d + .3, '#c49a66');
    if (k % 2) crown(x, floor + h, z, w - .3, d - .3, c); else { b.box(x - w * .2, floor + h + 1.1, z - 1, w * .45, 2.2, d * .5, c, {cast: true}); windowAt(x - w * .2, floor + h + 1.2, z - 1 + d * .25 + .02, .6, .8, false); }
    for (let row = 0; row < Math.floor(h / 3.1); row++) for (let i = 0, n = Math.max(2, Math.floor(w / 2.4)); i < n; i++) { const at = x - w / 2 + w * (i + .5) / n; if (!row && i === k % n) arch(at, floor, front, 1.15, 1.7, TIMBER); else windowAt(at, floor + 1.9 + row * 2.9, front, .72, 1.05, random() < .42); }
    for (let i = 0; i < 5; i++) b.cyl(x - w / 2 + w * (i + .5) / 5, floor + h - .55, front + .2, .08, .08, .7, TIMBER_DARK, {rx: Math.PI / 2, sides: 5});
    if (k % 3 === 1) { const aw = gridGeometry(THREE, 7, 5, (u, v) => [(u - .5) * w * .8, 2.9 - v * .75 - .12 * Math.sin(u * Math.PI) * v, v * 2.5]); b.add(aw, {x, y: floor, z: front, c: k === 1 ? '#a4532f' : '#c8b184', flip: true}); for (const s of [-1, 1]) b.cyl(x + s * w * .38, floor + 1.07, front + 2.42, .05, .05, 2.14, TIMBER, {sides: 5}); }
  });
  // Round watchtower.
  b.cyl(77.5, floor + 7.2, -59, 3.5, 4.5, 14.4, '#e0ae86', {sides: 24, ground: floor, cast: true}).cyl(77.5, floor + 14.6, -59, 4.0, 3.7, .7, '#c49a66', {sides: 24});
  for (let i = 0; i < 14; i++) { const a = i / 14 * 6.283; b.box(77.5 + Math.cos(a) * 3.65, floor + 15.5, -59 + Math.sin(a) * 3.65, .55, 1.2, .95, '#e0ae86', {ry: -a}); }
  for (const a of [.6, 1.3, 2.0]) b.box(77.5 + Math.cos(a) * 3.85, floor + 10, -59 + Math.sin(a) * 3.85, .3, 1.5, .5, SHADOW, {ry: -a});
  arch(77.5, floor, -54.6, 1.7, 2.3, TIMBER_DARK);

  // Cargo: muted containers with pressed ribs, and a derrick to lift them.
  const cargo = (x, y, z, c) => { b.box(x, y + 1.3, z, 6.1, 2.6, 2.45, c, {cast: true}); const dark = new THREE.Color(c).multiplyScalar(.72); for (let i = 0; i < 13; i++) b.box(x - 2.8 + i * .466, y + 1.3, z + 1.25, .16, 2.3, .07, dark); for (const e of [0, 2.5]) b.box(x, y + .05 + e, z, 6.2, .16, 2.55, dark); };
  cargo(60, floor, -44.5, '#7d4331'); cargo(66.6, floor, -44.2, '#4b6261'); cargo(60.6, floor + 2.6, -44.5, '#a98a58'); cargo(66.2, floor, -47.4, '#8b7a5e'); cargo(73.4, floor, -44.8, '#5a4636');
  if (!without.crane) { const c = '#b0813a', x = 54, z = -41, h = 12.5, tip = [44.5, floor + 15.8, -38.2]; b.box(x, floor + .4, z, 3, .8, 3, IRON, {cast: true});
    for (const sx of [-.7, .7]) for (const sz of [-.7, .7]) b.bar([x + sx, floor, z + sz], [x + sx * .5, floor + h, z + sz * .5], .11, c);
    for (let i = 0; i < 7; i++) { const y = floor + .9 + i * 1.65, k = .7 - i * .03; b.bar([x - k, y, z + k], [x + k, y + 1.6, z + k], .055, c).bar([x + k, y, z - k], [x + k, y + 1.6, z + k], .055, c).bar([x + k, y, z + k], [x - k, y + 1.6, z + k], .055, c); }
    for (const s of [-.4, .4]) b.bar([x, floor + 4.2, z + s], [tip[0], tip[1], tip[2] + s * .3], .1, c);
    for (let i = 0; i < 9; i++) { const u = i / 9, w = (i + 1) / 9, at = (t, s) => [x + (tip[0] - x) * t, floor + 4.2 + (tip[1] - floor - 4.2) * t, z + (tip[2] - z) * t + s * .4 * (1 - .7 * t)]; b.bar(at(u, -1), at(w, 1), .05, c); }
    b.bar([x, floor + h, z], tip, .035, IRON).bar([x, floor + h, z], [x + 4.5, floor + .5, z - 3], .035, IRON).bar(tip, [tip[0], floor + 5.2, tip[2]], .03, IRON).box(tip[0], floor + 4.9, tip[2], .5, .7, .35, '#8a4a2c').box(x + .2, floor + 1.9, z, 1.9, 2.0, 1.9, '#8f6b36'); }

  // Street lamps on the pier and quay.
  for (const [x, z] of [[28.9, -33], [28.9, -13], [28.9, 1.5], [36.5, -39.2], [51, -39.2], [70, -39.2], [11.5, -54]]) { const y = x < 31 && z > -37 ? PIER.top : floor; b.cyl(x, y + 2.4, z, .08, .13, 4.8, IRON, {sides: 8}).cyl(x, y + .3, z, .16, .24, .6, IRON, {sides: 8}).cyl(x, y + 5.45, z, .06, .4, .32, IRON, {sides: 8}); glow.cyl(x, y + 5.05, z, .27, .17, .55, LAMP, {sides: 8}); lamp(x, y + 5.05, z, 3.4); }

  // Date palms: leaning trunks, drooping fronds.
  for (const [x, z, h, lean] of [[10.6, -64, 8.5, .8], [10.8, -44, 7.2, 1.0], [57.5, -54, 8.2, -.6], [69.5, -58, 9.2, .9], [84, -52, 7.8, -1], [84.4, -61, 9.6, -.5], [34.5, -42, 6.6, -.5]]) {
    const turn = random() * 6.283, tx = t => x + lean * t * t * 1.5, pieces = 8;
    for (let i = 0; i < pieces; i++) { const t = (i + .5) / pieces; b.cyl(tx(t), floor + h * t, z, .23 - .05 * t, .29 - .05 * t, h / pieces * 1.04, i % 2 ? '#7a6145' : '#6b5339', {sides: 8, rz: -lean * t * 3 / h}); }
    b.ball(tx(1), floor + h, z, .42, '#6f5a35', {sides: 8, rows: 6}); solidsPalm(b, tx(1), floor + h, z);
    for (let f = 0; f < 15; f++) { const a = turn + f * 2.399, rise = .95 - (f / 15) * 1.15, long = 3.1 + random() * .9, shade = ['#5f7339', '#4f6431', '#77813f'][f % 3];
      const leaf = gridGeometry(THREE, 8, 3, (u, v) => { const out = long * u * (1 - .12 * u), up = rise * long * .55 * u - long * .62 * u * u, half = .46 * Math.sin(Math.PI * Math.pow(clamp(u * .94 + .05, 0, 1), .62)), s = v - .5; return [out, up - Math.abs(s) * half * 1.1, s * 2 * half]; });
      b.add(leaf, {x: tx(1), y: floor + h + .15, z, ry: a, c: shade, flip: true}); }
  }

  // Two dhows moored in the basin behind the pier, away from the berth.
  for (const [x, z, ry, s] of without.dhows ? [] : [[36.2, -13, .04, 1], [50, -31.5, 1.62, .86]]) {
    const turn = new THREE.Matrix4().makeRotationY(ry), at = (lx, ly, lz) => { const p = new THREE.Vector3(lx * s, ly * s, lz * s).applyMatrix4(turn); return [p.x + x, p.y, p.z + z]; };
    const sheer = t => 1.35 + (t > 0 ? 1.9 * t * t : 1.7 * t * t), half = t => 2.15 * Math.pow(Math.max(0, 1 - Math.pow(Math.abs(t), t > 0 ? 3.4 : 2.1)), .62) + (t > .9 ? .35 : 0);
    const hull = (inset, lift) => gridGeometry(THREE, 21, 9, (u, v) => { const t = u * 2 - 1, a = v * 2 - 1, w = half(t) * inset, deep = 1 - Math.pow(Math.abs(a), 2.4), top = sheer(t); return [Math.sign(a) * Math.pow(Math.abs(a), .7) * w, top - deep * (top + .95) * lift, t * 7.6 - (t < 0 ? (1 - Math.abs(a)) * t * .2 : 0)]; });
    const opts = {x, y: 0, z, ry, sx: s, sy: s, sz: s};
    b.add(hull(1, 1), {...opts, c: '#6f4a2d', flip: true}).add(hull(.93, .36), {...opts, y: -.02, c: '#a98759', flip: true});
    for (const e of [-1, 1]) for (let i = 0; i < 20; i++) { const t0 = i / 10 - 1, t1 = (i + 1) / 10 - 1; b.bar(at(e * half(t0), sheer(t0), t0 * 7.6), at(e * half(t1), sheer(t1), t1 * 7.6), .075 * s, e > 0 ? '#d8c39a' : '#cdb78d'); }
    const foot = at(0, .6, -.9), head = at(0, 11.4, -1.9), low = at(-.3, 4.4, -6.6), high1 = at(.25, 13.4, 4.4);
    b.bar(foot, head, .13 * s, TIMBER).bar(low, high1, .085 * s, TIMBER); const furl = gridGeometry(THREE, 12, 7, (u, v) => { const a = v * 6.283, r = .25 * Math.sin(Math.PI * u) + .05; return [low[0] + (high1[0] - low[0]) * u + Math.cos(a) * r, low[1] + (high1[1] - low[1]) * u - r * .9 + Math.sin(a) * r, low[2] + (high1[2] - low[2]) * u]; }); b.add(furl, {c: '#e0d2b2', flip: true});
    for (const e of [-1, 1]) b.bar(head, at(e * 1.9, 1.5, 1.2), .022, '#8f7d5c'); b.bar(head, at(0, 3, -7.5), .022, '#8f7d5c').bar(head, at(0, 3.1, 7.4), .022, '#8f7d5c');
    const cabin = at(0, 2.35, 4.7); b.box(cabin[0], cabin[1], cabin[2], 2.7 * s, 1.5 * s, 2.8 * s, '#8a6140', {ry}).box(cabin[0], cabin[1] + .85 * s, cabin[2], 3.1 * s, .14 * s, 3.3 * s, '#d8c39a', {ry});
  }

  // Lighthouse on its own rock, in the original position.
  const lx = -24, lz = -49;
  for (let i = 0; i < 26; i++) { const a = i * 2.399, r = 1.5 + 4.4 * Math.sqrt(i / 26), size = 1.1 + random() * 1.5; b.add(new THREE.IcosahedronGeometry(size, 1), {x: lx + Math.cos(a) * r, y: .75 - r * .24, z: lz + Math.sin(a) * r, rx: random() * 3, ry: random() * 3, sx: 1 + random() * .5, sy: .72, c: ['#8f7a5d', '#a38c6b', '#75634c'][i % 3]}); }
  b.cyl(lx, 1.5, lz, 3.4, 3.8, 2.2, STONE, {sides: 20, ground: .2}).cyl(lx, 2.72, lz, 3.6, 3.6, .24, '#c9b797', {sides: 20});
  const radius = y => 2.15 - .085 * (y - 2.8), bands = ['#f3e2c4', '#f3e2c4', '#a65a3a', '#f3e2c4', '#f3e2c4', '#a65a3a', '#f3e2c4'];
  bands.forEach((c, i) => { const y0 = 2.8 + i * 2.05; b.cyl(lx, y0 + 1.025, lz, radius(y0 + 2.05), radius(y0), 2.05, c, {sides: 28}); if (i % 2 === 0) b.box(lx + .2, y0 + 1.1, lz + radius(y0 + 1.1) - .04, .5, .95, .16, SHADOW); });
  b.cyl(lx, 17.35, lz, 2.0, 1.15, .6, '#d2c2a3', {sides: 28}).cyl(lx, 17.72, lz, 2.1, 2.1, .16, IRON, {sides: 28});
  for (let i = 0; i < 14; i++) { const a = i / 14 * 6.283, e = (i + 1) / 14 * 6.283, p = (q, y) => [lx + Math.cos(q) * 1.98, y, lz + Math.sin(q) * 1.98]; b.bar(p(a, 17.8), p(a, 18.75), .035, IRON); for (const y of [18.3, 18.75]) b.bar(p(a, y), p(e, y), .03, IRON); }
  for (let i = 0; i < 8; i++) { const a = i / 8 * 6.283; b.bar([lx + Math.cos(a) * 1.1, 17.8, lz + Math.sin(a) * 1.1], [lx + Math.cos(a) * 1.1, 19.9, lz + Math.sin(a) * 1.1], .05, IRON); }
  glow.cyl(lx, 18.85, lz, .62, .62, 1.5, '#ffe3a8', {sides: 16}); b.cyl(lx, 20.0, lz, 1.35, 1.35, .2, IRON, {sides: 20}).add(new THREE.SphereGeometry(1.25, 20, 8, 0, 6.2832, 0, Math.PI / 2), {x: lx, y: 20.1, z: lz, sy: .8, c: '#8f452b'}).cyl(lx, 21.5, lz, .04, .07, 1.1, IRON, {sides: 6}); lamp(lx, 18.85, lz, 8);
  return {geometry: b.build(), glow: glow.build(), lights, solids: b.solids.concat(solids)};
}
function solidsPalm(b, x, y, z) { b.solids.push([x - 1.5, y - .9, z - 1.5, x + 1.5, y + .3, z + 1.5]); }

/** Deck paint with the long shadows the low sun throws across it. */
function createDeckTexture(THREE, solids, sun, scale, contacts = []) {
  const w = QUAY.x1 - QUAY.x0, d = PIER.z1 - QUAY.z0, nx = Math.round(w * scale), nz = Math.round(d * scale), data = new Uint8Array(nx * nz * 4), random = randomStream(88);
  const stain = new Float32Array(64 * 64).map(() => random()), soft = (x, z) => { const i = Math.floor(x), j = Math.floor(z), u = x - i, v = z - j, g = (a, c) => stain[((c & 63) << 6) + (a & 63)]; return (g(i, j) * (1 - u) + g(i + 1, j) * u) * (1 - v) + (g(i, j + 1) * (1 - u) + g(i + 1, j + 1) * u) * v; };
  const blocked = (x, z) => { for (const [x0, y0, z0, x1, y1, z1] of solids) { const ax = (x0 - x) / sun.x, bx = (x1 - x) / sun.x, az = (z0 - z) / sun.z, bz = (z1 - z) / sun.z, ay = (y0 - 1.9) / sun.y, by = (y1 - 1.9) / sun.y; if (Math.max(Math.min(ax, bx), Math.min(az, bz), ay, .01) < Math.min(Math.max(ax, bx), Math.max(az, bz), by)) return 1; } return 0; };
  const joint = (v, width) => { const f = v - Math.floor(v); return Math.min(f, 1 - f) < width; };
  for (let j = 0, i = 0; j < nz; j++) for (let k = 0; k < nx; k++, i++) {
    const x = QUAY.x0 + (k + .5) / scale, z = QUAY.z0 + (j + .5) / scale, pier = z > QUAY.z1; let c, tone = .84 + .22 * soft(x * .33, z * .33) + .12 * (soft(x * 2.1, z * 2.1) - .5);
    if (pier) { const plank = Math.floor(z / .62); c = [128, 101, 74]; tone *= .82 + .34 * stain[(plank * 37) & 4095]; if (joint(z / .62, .09)) tone *= .55; if (x > 13.5 && x < 13.85) { c = [196, 160, 88]; } }
    else { const row = Math.floor(z / 1.9), off = (row & 1) * 1.1, slab = Math.floor((x + off) / 2.3); c = [181, 158, 124]; tone *= .88 + .2 * stain[(row * 71 + slab * 13) & 4095]; if (joint(z / 1.9, .025) || joint((x + off) / 2.3, .02)) tone *= .72; }
    let lit = 0; for (const [a, e] of [[-.14, -.05], [.12, .08], [.02, -.16], [-.03, .14]]) lit += blocked(x + a, z + e) ? 0 : .25;
    let touch = 1; for (const [x0, , z0, x1, , z1] of contacts) { const gap = Math.hypot(Math.max(x0 - x, 0, x - x1), Math.max(z0 - z, 0, z - z1)); if (gap < 1.6) touch = Math.min(touch, .5 + .5 * smooth(0, 1.6, gap)); }
    const day = (.46 + .62 * lit) * touch, cool = 1 - lit; data.set([clamp(c[0] * tone * day, 0, 255), clamp(c[1] * tone * day * (1 + .04 * cool), 0, 255), clamp(c[2] * tone * day * (1 + .16 * cool), 0, 255), 255], i * 4);
  }
  const texture = new THREE.DataTexture(data, nx, nz, THREE.RGBAFormat); texture.colorSpace = THREE.SRGBColorSpace; texture.magFilter = THREE.LinearFilter; texture.minFilter = THREE.LinearMipmapLinearFilter; texture.generateMipmaps = true; texture.anisotropy = 8; texture.needsUpdate = true; return texture;
}
function deckGeometry(THREE) {
  const position = [], normal = [], uv = [], index = [], w = QUAY.x1 - QUAY.x0, d = PIER.z1 - QUAY.z0;
  for (const [a, top] of [[QUAY, QUAY.top + .02], [{...PIER, z0: QUAY.z1}, PIER.top + .03]]) { const n = position.length / 3; for (const [x, z] of [[a.x0, a.z0], [a.x1, a.z0], [a.x1, a.z1], [a.x0, a.z1]]) { position.push(x, top, z); normal.push(0, 1, 0); uv.push((x - QUAY.x0) / w, (z - QUAY.z0) / d); } index.push(n, n + 2, n + 1, n, n + 3, n + 2); }
  const geometry = new THREE.BufferGeometry(); geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3)); geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3)); geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); geometry.setIndex(index); return geometry;
}

/** Truck-mounted coastal battery on a sandbagged stand. Faces -X, like the side=1 original. */
function modelLauncher(THREE) {
  const b = createBuilder(THREE), olive = '#c79f74', dark = '#77604a', random = randomStream(311);
  b.box(0, .12, 0, 7.4, .5, 11, '#8d7a5c');
  b.box(.4, 1.25, .2, 2.5, .5, 9.2, dark).box(.4, 2.2, -3.7, 2.6, 1.9, 1.9, olive, {ground: .3}).box(.4, 2.55, -4.67, 2.2, .85, .08, '#1d2527').box(-.92, 2.55, -3.75, .06, .8, 1.2, '#1d2527').box(.4, 1.5, -4.75, 2.6, .5, .3, dark);
  for (const z of [-3.6, -.6, 1.2, 3.6]) for (const s of [-1, 1]) b.cyl(.4 + s * 1.2, .88, z, .62, .62, .45, '#1f2121', {rz: Math.PI / 2, sides: 16}).cyl(.4 + s * 1.44, .88, z, .26, .26, .06, olive, {rz: Math.PI / 2, sides: 10});
  b.cyl(.4, 1.85, 1.3, 1.15, 1.3, .8, dark, {sides: 18});
  // Four canisters raised over the sea.
  const tilt = .62, at = (along, up) => [.6 - Math.cos(tilt) * along - Math.sin(tilt) * up, 2.5 + Math.sin(tilt) * along + Math.cos(tilt) * -up];
  for (const s of [-1, 1]) { const [x, y] = at(.2, .1); b.box(x, y - .5, 1.3 + s * 1.25, .5, 1.5, .25, dark); for (const u of [0, .92]) { const [cx, cy] = at(1.1, -u - .45); b.box(cx, cy, 1.3 + s * .56, 5.6, .84, .98, s > 0 ? olive : '#b58f67', {rz: -tilt}); const [mx, my] = at(3.95, -u - .45); b.box(mx, my, 1.3 + s * .56, .12, .68, .8, '#b0602f', {rz: -tilt}); for (const k of [-.9, 1.1, 3.1]) { const [rx, ry] = at(k, -u - .45); b.box(rx, ry, 1.3 + s * .56, .14, .92, 1.06, dark, {rz: -tilt}); } } }
  b.bar([.9, 1.9, 1.3], [...at(2.2, 0), 1.3], .12, '#8f8f86');
  for (let i = 0; i < 2; i++) for (let k = 0; k < 13; k++) b.ball(-3.35 + .15 * i + random() * .12, .45 + i * .36, -5.2 + k * .85 + i * .4, .5, ['#a48d66', '#97805b', '#b09a72'][(k + i) % 3], {sides: 7, rows: 5, sy: .45, sx: .62});
  for (const z of [-5.4, 5.4]) for (let k = 0; k < 6; k++) b.ball(-2.9 + k * .85, .45, z + random() * .1, .5, ['#a48d66', '#97805b'][k % 2], {sides: 7, rows: 5, sy: .45, sz: .62});
  b.bar([1.4, 3.1, -3.4], [1.5, 6.2, -3.3], .025, dark);
  return b.build();
}

/** Concrete pad and sandbag ring for a modelled gun. */
function modelFooting(THREE) {
  const b = createBuilder(THREE), random = randomStream(97); b.cyl(0, -.9, -.7, 4.6, 5.4, 2.6, '#9a8767', {sides: 20}).cyl(0, .40, -.7, 4.5, 4.7, .16, '#b7a27e', {sides: 20});
  for (let row = 0; row < 2; row++) for (let k = 0; k < 22; k++) { const a = (k + row * .5) / 22 * 6.283; if (Math.abs(Math.atan2(Math.sin(a - 1.571), Math.cos(a - 1.571))) < .62) continue; b.ball(Math.cos(a) * 5.0, .42 + row * .42, -.7 + Math.sin(a) * 5.0, .62, ['#a48d66', '#97805b', '#b09a72'][(k + row) % 3], {sides: 7, rows: 5, sy: .44, sz: .62 + random() * .08, ry: -a - 1.571}); }
  return b.build();
}

// ---- Install -----------------------------------------------------------------
/** Returns null unless the cinematic comparison is active. */
export function installHeroScene(THREE, {comparison, ...options}) {
  if (!comparison) return null;
  const hero = createHeroScene(THREE, options);
  comparison.attach(hero.setEnabled);
  return hero;
}

export function createHeroScene(THREE, {scene, ocean, captain, harbor, replaced: originals = [], channelAt, courseLength, zones, quality = 'high'}) {
  const high = quality !== 'mobile', owned = [], own = item => { owned.push(item); return item; };
  const root = new THREE.Group(); root.name = 'Hero scene';
  const extra = {uHull: {value: new THREE.Vector4(...HULL_FOAM.foam)}, uWakeHull: {value: new THREE.Vector2(...HULL_FOAM.wake)}, uDeck: {value: 0}, uFloat: {value: new THREE.Vector3()}, uSea: {value: own(createSeaTexture(THREE, 256))}, uBanks: {value: own(createBankTexture(THREE, {channelAt, courseLength, zones}))}};
  const uniforms = Object.assign(extra, ocean.uniforms); // same uniform objects: ocean.update() drives both materials

  // Sea surface: the ocean's own mesh and vertex stage, another fragment stage.
  const seaBefore = ocean.mesh.material, waves = ocean.material.vertexShader.split('varying')[0];
  const seaMaterial = own(new THREE.ShaderMaterial({name: 'Cinematic sea', uniforms, vertexShader: ocean.material.vertexShader, fragmentShader: seaFragment()}));

  // Wake ribbon. Columns sit closer together around the propeller wash.
  const across = Array.from({length: WAKE_COLUMNS}, (_, i) => { const t = i / (WAKE_COLUMNS - 1) * 2 - 1; return Math.sign(t) * Math.pow(Math.abs(t), 1.35); });
  const wakeGeometry = own(new THREE.BufferGeometry()), count = WAKE_SAMPLES * WAKE_COLUMNS, place = new Float32Array(count * 3), info = new Float32Array(count * 4), strip = [];
  for (let i = 0; i < WAKE_SAMPLES - 1; i++) for (let j = 0; j < WAKE_COLUMNS - 1; j++) { const a = i * WAKE_COLUMNS + j, c = a + WAKE_COLUMNS; strip.push(a, c, a + 1, a + 1, c, c + 1); }
  const placeAttribute = new THREE.BufferAttribute(place, 3).setUsage(THREE.DynamicDrawUsage), infoAttribute = new THREE.BufferAttribute(info, 4).setUsage(THREE.DynamicDrawUsage), churned = new Float32Array(count), churnAttribute = new THREE.BufferAttribute(churned, 1).setUsage(THREE.DynamicDrawUsage);
  wakeGeometry.setAttribute('position', placeAttribute); wakeGeometry.setAttribute('aWake', infoAttribute); wakeGeometry.setAttribute('aChurn', churnAttribute); wakeGeometry.setIndex(strip);
  const wake = new THREE.Mesh(wakeGeometry, own(new THREE.ShaderMaterial({name: 'Cinematic wake', uniforms, vertexShader: wakeVertex(waves), fragmentShader: wakeFragment(), transparent: true, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4})));
  wake.name = 'Wake'; wake.frustumCulled = false; wake.renderOrder = 1; wake.visible = false; root.add(wake);
  const trail = Array.from({length: WAKE_SAMPLES}, () => ({x: 0, z: 0, heading: 0, speed: 0, birth: 0, run: 0, churn: 0})); let head = -1, used = 0, clock = 0, lastTime = 0, lastX = 0, lastZ = 0, distance = 0, shape = HULL_FOAM;

  function updateWake(dt, time, run, sailing) {
    const speed = sailing ? Math.abs(run.speed) : 0, step = Math.hypot(run.x - lastX, run.z - lastZ);
    if (time < lastTime || step > 40) { head = -1; used = 0; clock = 0; distance = 0; } else distance += step;
    lastTime = time; lastX = run.x; lastZ = run.z; clock += dt;
    const live = {x: run.x + Math.sin(run.heading) * shape.stern, z: run.z + Math.cos(run.heading) * shape.stern, heading: run.heading, speed, birth: time, run: distance, churn: api.churn};
    if (speed > .4 && (head < 0 || clock >= WAKE_STEP)) { head = (head + 1) % WAKE_SAMPLES; used = Math.min(used + 1, WAKE_SAMPLES - 1); clock = 0; Object.assign(trail[head], live); }
    let shown = used > 0 && time - trail[head].birth < WAKE_LIFE;
    for (let i = 0; i < WAKE_SAMPLES; i++) {
      const s = i === 0 && speed > .4 ? live : trail[(head - Math.min(Math.max(i - 1, 0), Math.max(used - 1, 0)) + WAKE_SAMPLES) % WAKE_SAMPLES], age = time - s.birth, half = 6 + age * (2.1 + s.speed * .115), cx = Math.cos(s.heading), cz = -Math.sin(s.heading);
      for (let j = 0; j < WAKE_COLUMNS; j++) { const k = i * WAKE_COLUMNS + j, o = across[j] * half; place[k * 3] = s.x + cx * o; place[k * 3 + 1] = 0; place[k * 3 + 2] = s.z + cz * o; info[k * 4] = o; info[k * 4 + 1] = s.birth; info[k * 4 + 2] = s.speed; info[k * 4 + 3] = s.run; churned[k] = s.churn; }
    }
    wake.visible = shown; if (shown) { placeAttribute.needsUpdate = true; infoAttribute.needsUpdate = true; churnAttribute.needsUpdate = true; }
    ocean.wake.visible = false;
  }

  // Harbour and launchers.
  const wear = own(createWearTexture(THREE)), solid = own(new THREE.MeshStandardMaterial({vertexColors: true, map: wear, roughness: .93, metalness: 0, envMapIntensity: .45, emissive: '#2b1c0e', emissiveIntensity: .55})), shine = own(new THREE.MeshBasicMaterial({vertexColors: true}));
  const makeHarbour = (change = {}) => {
  const model = modelHarbour(THREE, high, change), port = new THREE.Group(); port.position.copy(harbor.position); port.name = 'Harbour';
  const deck = new THREE.Mesh(own(deckGeometry(THREE)), own(new THREE.MeshStandardMaterial({map: own(createDeckTexture(THREE, model.solids, ocean.sunDirection, high ? 6 : 3, (change.solids || []).filter(s => s[1] < 2))), roughness: .95}))); deck.receiveShadow = true;
  port.add(new THREE.Mesh(own(model.geometry), solid), new THREE.Mesh(own(model.glow), shine), deck);
  { const size = 32, data = new Uint8Array(size * size * 4); for (let i = 0; i < size * size; i++) { const r = Math.hypot(i % size - 15.5, Math.floor(i / size) - 15.5) / 15.5, a = Math.pow(Math.max(0, 1 - r), 2.4); data.set([255, 205, 138, 255 * a], i * 4); }
    const halo = own(new THREE.DataTexture(data, size, size, THREE.RGBAFormat)); halo.magFilter = halo.minFilter = THREE.LinearFilter; halo.needsUpdate = true; const halos = own(new THREE.SpriteMaterial({map: halo, transparent: true, opacity: .55, depthWrite: false, blending: THREE.AdditiveBlending}));
    for (const [x, y, z, s] of model.lights) { const sprite = new THREE.Sprite(halos); sprite.position.set(x, y, z); sprite.scale.setScalar(s); port.add(sprite); } }
  return port; };
  const port = makeHarbour(); let shown = port;
  root.add(port);
  const battery = new THREE.InstancedMesh(own(modelLauncher(THREE)), solid, zones.length), spot = new THREE.Object3D(); battery.name = 'Launchers';
  zones.forEach((zone, i) => { const ch = channelAt(zone.z); spot.position.set(ch.center + zone.side * (ch.halfWidth + 17), 4, zone.z); spot.rotation.y = zone.side > 0 ? 0 : Math.PI; spot.updateMatrix(); battery.setMatrixAt(i, spot.matrix); }); battery.computeBoundingSphere(); root.add(battery);
  scene.add(root);

  // The sign is kept from the original; everything else there is replaced.
  const replaced = [...harbor.children.filter(o => !(o.geometry?.type === 'PlaneGeometry' && o.material?.map)), ...originals]; // launchers, and the buoy that stood inside the pier
  const captainSize = captain.scale.x; let enabled = false;
  function setEnabled(value) {
    enabled = !!value; root.visible = enabled; ocean.mesh.material = enabled ? seaMaterial : seaBefore;
    for (const object of replaced) object.visible = !enabled;
    captain.scale.setScalar(captainSize * (enabled ? CAPTAIN_FACTOR : 1));
  }
  setEnabled(true);
  let triangles = strip.length / 3; for (const mesh of port.children) if (mesh.isMesh) triangles += mesh.geometry.index.count / 3; triangles += battery.geometry.index.count / 3 * zones.length;
  // churn: extra foam laid into the wake right now; only the dynamic sea sets it.
  /** Another vessel's waterline; null brings back the original's. */
  function setHull(value) {
    shape = value || HULL_FOAM; uniforms.uHull.value.set(...shape.foam); uniforms.uWakeHull.value.set(...shape.wake); uniforms.uDeck.value = shape.deck;
    for (const material of api.seaMaterials) if (!!material.defines.LOW_DECK !== shape.deck > 0) { if (shape.deck) material.defines.LOW_DECK = 1; else delete material.defines.LOW_DECK; material.needsUpdate = true; }
  }
  /** Shows a harbour from makeHarbour(), or the standard one. */
  function setHarbour(value) { const next = value || port; if (next === shown) return; root.remove(shown); root.add(next); shown = next; }
  const api = {root, wake, seaMaterial, uniforms, churn: 0, setEnabled, setHull, makeHarbour, setHarbour, seaMaterials: [seaMaterial], solid, battery, footing: () => modelFooting(THREE), get harbour() { return shown; }, stats: {triangles}, get enabled() { return enabled; },
    update(dt, time, run, sailing) {
      if (!enabled) return;
      updateWake(dt, time, run, sailing);
      captain.scale.setScalar(captainSize * CAPTAIN_FACTOR); // the animator restores its own rest scale on reset
    },
    dispose() { setEnabled(false); scene.remove(root); for (const item of owned) item.dispose(); battery.dispose(); }};
  return api;
}
