/**
 * Cinematic arid coastline. Visual prototype, inspired by Musandam limestone;
 * it is not a map and carries no geographic data.
 *
 * Purely cosmetic: it reads channelAt() and never touches a run, input, timing,
 * score or replay. All randomness comes from a private seeded table.
 * Every vertex stays at least SHORE_CLEARANCE outside the navigable channel,
 * the same clearance the original rocks keep.
 *
 * Part of the public look (see presentation.js); ?look=classic turns it off. On localhost it is
 * off unless asked for: open /?coast=cinematic, then press C to compare with the original coast.
 */
export const SHORE_CLEARANCE = 9;
export const COAST_PARAM = 'coast';

const BED_PERIOD = 128, BED_TEXELS = 1024, NEAR_DEPTH = 170, SEA_FLOOR = -5;
const Z_START = 270, Z_END = -2260;

/** `look` comes from presentation.js; the caller passes it in, so this module depends on nothing. */
export function coastlineRequested(place = globalThis.location, look = 'classic') {
  if (look !== 'review') return look === 'public';
  return new URLSearchParams(place.search).get(COAST_PARAM) === 'cinematic';
}

const clamp = (x, lo, hi) => Math.max(lo, Math.min(hi, x));
const mix = (a, b, t) => a + (b - a) * t;
const smooth = (lo, hi, x) => { const t = clamp((x - lo) / (hi - lo), 0, 1); return t * t * (3 - 2 * t); };
function randomStream(seed) {
  let s = seed >>> 0;
  return () => { s = (s + 0x6D2B79F5) >>> 0; let t = Math.imul(s ^ (s >>> 15), s | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

// ---- Noise -----------------------------------------------------------------
const PERM = new Uint8Array(512);
{ const random = randomStream(20261), order = Array.from({length: 256}, (_, i) => i);
  for (let i = 255; i > 0; i--) { const j = Math.floor(random() * (i + 1)); [order[i], order[j]] = [order[j], order[i]]; }
  for (let i = 0; i < 512; i++) PERM[i] = order[i & 255]; }
const GX = new Float32Array(256), GY = new Float32Array(256);
for (let i = 0; i < 256; i++) { GX[i] = Math.cos(i * 2.399963); GY[i] = Math.sin(i * 2.399963); }
/** Gradient noise, roughly -1..1. A period makes it tile for textures. */
function noise(x, y, period = 0) {
  const xi = Math.floor(x), yi = Math.floor(y), fx = x - xi, fy = y - yi;
  const wrap = n => (period ? ((n % period) + period) % period : n) & 255;
  const x0 = wrap(xi), x1 = wrap(xi + 1), y0 = wrap(yi), y1 = wrap(yi + 1);
  const u = fx * fx * fx * (fx * (fx * 6 - 15) + 10), v = fy * fy * fy * (fy * (fy * 6 - 15) + 10);
  const a = PERM[PERM[x0] + y0], b = PERM[PERM[x1] + y0], c = PERM[PERM[x0] + y1], d = PERM[PERM[x1] + y1];
  return 1.45 * mix(mix(GX[a] * fx + GY[a] * fy, GX[b] * (fx - 1) + GY[b] * fy, u),
    mix(GX[c] * fx + GY[c] * (fy - 1), GX[d] * (fx - 1) + GY[d] * (fy - 1), u), v);
}
const ridge = (x, y) => { const r = 1 - Math.min(1, Math.abs(noise(x, y)) * 1.7); return r * r; };
/** Crest lines without needle peaks: octaves erode each other instead of adding up. */
const range = (x, y) => { const a = 1 - Math.min(1, Math.abs(noise(x, y)) * 1.35), b = 1 - Math.min(1, Math.abs(noise(x * 2.3 + 5, y * 2.3)) * 1.35), c = noise(x * 5.1, y * 5.1 + 9); return clamp(a * (.62 + .3 * b) + .07 * c, 0, 1); };
/** Tilted slab profile: long dip slope, short broken scarp. */
const slab = x => { const t = x - Math.floor(x); return t < .74 ? t / .74 : (1 - t) / .26; };

// ---- Limestone succession ---------------------------------------------------
// One list of beds drives both geometry (hard beds stand as risers, soft beds
// weather back into ledges) and colour, so what looks layered is layered.
function createBeds() {
  const random = randomStream(771), color = new Float32Array(BED_TEXELS * 3), hard = new Float32Array(BED_TEXELS);
  const massive = [[.50, .375, .255], [.44, .335, .235], [.56, .44, .31], [.39, .295, .205]];
  const recessive = [[.23, .145, .09], [.31, .165, .085], [.18, .14, .115], [.33, .225, .135]];
  let texel = 0, hardBed = true;
  while (texel < BED_TEXELS) {
    const thickness = hardBed ? 3.2 + random() * 8 : 1 + random() * 3.2;
    const tone = (hardBed ? massive : recessive)[Math.floor(random() * 4)], level = .9 + random() * .2;
    const end = Math.min(BED_TEXELS, texel + Math.max(4, Math.round(thickness / BED_PERIOD * BED_TEXELS)));
    for (; texel < end; texel++) {
      for (let k = 0; k < 3; k++) color[texel * 3 + k] = tone[k] * level;
      hard[texel] = hardBed ? .8 + random() * .2 : random() * .2;
    }
    hardBed = !hardBed;
  }
  const rise = new Float32Array(BED_TEXELS + 1);
  for (let i = 0; i < BED_TEXELS; i++) rise[i + 1] = rise[i] + (hard[i] > .5 ? 1.6 : .16);
  const scale = BED_PERIOD / rise[BED_TEXELS];
  for (let i = 0; i <= BED_TEXELS; i++) rise[i] *= scale;
  const locate = b => { const turns = Math.floor(b / BED_PERIOD); return [turns, (b / BED_PERIOD - turns) * BED_TEXELS]; };
  return {color, hard,
    /** Averaged over about two metres, so ledges weather instead of snapping between columns. */
    hardness(b) { let sum = 0; for (let k = -2; k <= 2; k++) sum += hard[Math.min(BED_TEXELS - 1, Math.floor(locate(b + k * .5)[1]))]; return sum / 5; },
    terrace(b) { const [turns, t] = locate(b), i = Math.min(BED_TEXELS - 1, Math.floor(t)); return turns * BED_PERIOD + mix(rise[i], rise[i + 1], t - i); }};
}

// ---- Landform ----------------------------------------------------------------
/** Height field per bank: z along the course, v metres inland from the shoreline. */
export function createLandform({channelAt, courseLength, zones = []}) {
  const beds = createBeds();
  const pad = (side, z) => { let p = 0; for (const zone of zones) if (zone.side === side) p = Math.max(p, 1 - smooth(15, 34, Math.abs(z - zone.z))); return p; };
  function shoreline(side, z) {
    const ch = channelAt(z);
    let cove = 34 * smooth(.02, .85, noise(z / 118, side * 7.31 + 3.7)) + 9 * Math.max(0, noise(z / 37, side * 3.17 + 8.2) + .15);
    cove *= 1 - pad(side, z);
    // The harbour apron already occupies this stretch of the right bank.
    if (side > 0) cove += 30 * smooth(courseLength - 90, courseLength - 40, -z);
    return ch.halfWidth + SHORE_CLEARANCE + .4 + cove;
  }
  const fold = (side, z, v) => 34 * Math.sin(z / 205 + side * 1.7) + 12 * Math.sin(z / 71 + side * 2.3) + side * .2 * v + 9 * noise(z / 130, v / 130 + side * 4);
  function height(side, z, v) {
    const wander = noise(z / 210, v / 160 + side * 17);
    const valley = 1 - smooth(.04, .3, Math.abs(noise(z / 165 + wander * .35, side * 11.7 + v / 700)));
    const bulk = clamp(.52 + .75 * noise(z / 175, side * 5.3 + 9.1), 0, 1), stature = side > 0 ? 1 : .78;
    const run = 5 + 7 * clamp(noise(z / 43, side * 2.1) + .6, 0, 1.5) + 46 * valley * valley;
    const face = (12 + 40 * bulk * stature) * (1 - .84 * valley);
    const t = clamp(v / run, 0, 1);
    const relief = stature * (105 * smooth(8, 250, v) + 165 * smooth(210, 760, v));
    const crest = range(z / 235 + wander * .5, v / 190 + side * 3.3), spur = range(z / 96 + wander * .4, v / 105 + side * 6.1);
    const flatiron = slab(-z / 104 + wander * .9 + v / 310 + side * .31);
    let h = SEA_FLOOR + (face - SEA_FLOOR) * Math.pow(t, .72);
    h += relief * (.08 + .78 * crest * crest + .26 * spur) * (1 - .62 * valley) + (20 * flatiron + 10 * spur) * smooth(2, 60, v) * (1 - .7 * valley) * (.6 + .4 * stature);
    h -= 7 * ridge(z / 25 + wander, v / 95 + side) * smooth(2, 26, v);
    const b = h + fold(side, z, v);
    h = mix(h, beds.terrace(b) - fold(side, z, v), .9 * smooth(1.5, 9, h));
    const p = pad(side, z);
    if (p > 0) h = mix(h, SEA_FLOOR + 9.05 * smooth(0, 3, v) + Math.max(0, h - 4) * smooth(13, 38, v), p); // open ledge: launchers stay as visible as before
    return h;
  }
  return {beds, shoreline, fold, height, pad};
}

/** Coarse raster of one bank, used only to bake sunlight and occlusion. */
function createRaster(land, side) {
  const step = 8, nz = Math.ceil((Z_START - Z_END) / step) + 1, nv = 132, data = new Float32Array(nz * nv), shore = new Float32Array(nz);
  for (let i = 0; i < nz; i++) { const z = Z_START - i * step; shore[i] = land.shoreline(side, z); for (let j = 0; j < nv; j++) data[i * nv + j] = land.height(side, z, j * step); }
  return (offset, z) => {
    const fi = (Z_START - z) / step; if (fi < 0 || fi >= nz - 1) return SEA_FLOOR;
    const i = Math.floor(fi), ti = fi - i, fj = (offset - mix(shore[i], shore[i + 1], ti)) / step; if (fj < 0 || fj >= nv - 1) return SEA_FLOOR;
    const j = Math.floor(fj), tj = fj - j, k = i * nv + j;
    return mix(mix(data[k], data[k + 1], tj), mix(data[k + nv], data[k + nv + 1], tj), ti);
  };
}

// ---- Textures ---------------------------------------------------------------
/** Tiling rock detail. R mottling, G fractures, BA relief gradient (a true normal, no screen-space blocks). */
function createRockTexture(THREE, size) {
  const data = new Uint8Array(size * size * 4), relief = new Float32Array(size * size), random = randomStream(9091);
  /** Distance to the nearest cell wall of a tiling, jittered block pattern. */
  const cells = (nx, ny) => {
    const px = Float32Array.from({length: nx * ny}, random), py = Float32Array.from({length: nx * ny}, random);
    return (x, y) => {
      const cx = Math.floor(x * nx), cy = Math.floor(y * ny); let a = 9, b = 9;
      for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
        const k = ((cy + j + ny) % ny) * nx + (cx + i + nx) % nx, d = Math.hypot(cx + i + px[k] - x * nx, cy + j + py[k] - y * ny);
        if (d < a) { b = a; a = d; } else if (d < b) b = d;
      }
      return b - a;
    };
  };
  const joints = cells(8, 5), chips = cells(19, 15);
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const u = x / size, v = y / size, i = y * size + x;
    let f = 0, amplitude = .5, carved = 0; for (let p = 4; p <= 128; p *= 2) { const n = noise(u * p, v * p, p); f += amplitude * n; if (p > 4) carved += amplitude * Math.abs(n); amplitude *= .62; }
    // Joint blocks: straight-edged, taller than wide, broken up by the weathering noise.
    const bend = noise(u * 5, v * 5, 5) * .075 + noise(u * 16, v * 16, 16) * .022 + noise(u * 64, v * 64, 64) * .005;
    const lean = noise(u * 4 + 7, v * 4, 4) * .07;
    const joint = joints(u + bend, v + lean) + .10 * noise(u * 16, v * 16, 16), chip = chips(u + lean, v - bend) + .12 * noise(u * 32, v * 32, 32);
    const crack = Math.min(.25 + .75 * smooth(.01, .17, joint), .55 + .45 * smooth(.01, .22, chip));
    relief[i] = f * .55 - carved * .8 + crack * .34;
    data[i * 4] = 255 * clamp(.5 + f * .62, 0, 1); data[i * 4 + 1] = 255 * crack;
  }
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const at = (dx, dy) => relief[((y + dy + size) % size) * size + (x + dx + size) % size], i = (y * size + x) * 4, k = size / 512 * 2.6;
    data[i + 2] = 255 * clamp(.5 + (at(1, 0) - at(-1, 0)) * k, 0, 1); data[i + 3] = 255 * clamp(.5 + (at(0, 1) - at(0, -1)) * k, 0, 1);
  }
  return finishTexture(THREE, new THREE.DataTexture(data, size, size, THREE.RGBAFormat));
}
function finishTexture(THREE, texture) {
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping; texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearMipmapLinearFilter; texture.generateMipmaps = true; texture.anisotropy = 8; texture.needsUpdate = true;
  return texture;
}
function createBedTexture(THREE, beds) {
  const data = new Uint8Array(BED_TEXELS * 4);
  for (let i = 0; i < BED_TEXELS; i++) { for (let k = 0; k < 3; k++) data[i * 4 + k] = 255 * clamp(beds.color[i * 3 + k], 0, 1); data[i * 4 + 3] = 255 * beds.hard[i]; }
  return finishTexture(THREE, new THREE.DataTexture(data, BED_TEXELS, 1, THREE.RGBAFormat));
}

// ---- Shaders ----------------------------------------------------------------
// Haze resolves to the same sky function as atmosphere.js, so ridges dissolve
// into the sky that is actually behind them.
const AIR_GLSL = /* glsl */`
  uniform vec3 uSun;
  vec3 skyAt(vec3 d) {
    float h = max(d.y, 0.0), s = max(dot(d, uSun), 0.0);
    return mix(vec3(.53,.67,.72), vec3(.12,.31,.48), pow(h, .48)) + vec3(.48,.25,.09) * pow(s, 14.0) * (1.0 - h * .45);
  }
  vec3 aerial(vec3 color, vec3 world) {
    vec3 ray = world - cameraPosition; float d = length(ray);
    float density = .00045 * (1.0 + 1.2 * exp(-max(world.y, 0.0) / 26.0));
    return mix(color, skyAt(ray / d) * .93, 1.0 - exp(-d * density));
  }
`;
const ROCK_VERTEX = /* glsl */`
  #ifdef BOULDER
    attribute vec3 aInstance; // bed offset, sunlight, occlusion
  #else
    attribute vec3 aRock; // bed coordinate, sunlight, occlusion
  #endif
  varying vec3 vWorld; varying vec3 vNormalW; varying vec3 vRock;
  void main() {
    #ifdef BOULDER
      mat4 m = modelMatrix * instanceMatrix;
      vRock = vec3(aInstance.x + (m * vec4(position, 1.0)).y, aInstance.yz);
    #else
      mat4 m = modelMatrix; vRock = aRock;
    #endif
    vec4 world = m * vec4(position, 1.0);
    vWorld = world.xyz; vNormalW = normalize(mat3(m) * normal);
    gl_Position = projectionMatrix * viewMatrix * world;
  }
`;
const ROCK_FRAGMENT = /* glsl */`
  uniform sampler2D uRock; uniform sampler2D uBeds; uniform float uTime;
  varying vec3 vWorld; varying vec3 vNormalW; varying vec3 vRock;
  #include <common>
  ${AIR_GLSL}
  // Triplanar lookup; also accumulates the world-space gradient of the relief.
  vec2 wrapRock(vec3 p, vec3 w, inout vec3 slope, float strength) {
    vec4 a = texture2D(uRock, p.zy), b = texture2D(uRock, p.xz), c = texture2D(uRock, p.xy);
    vec2 ga = a.ba - .5, gb = b.ba - .5, gc = c.ba - .5;
    slope += strength * (w.x * vec3(0.0, ga.y, ga.x) + w.y * vec3(gb.x, 0.0, gb.y) + w.z * vec3(gc.x, gc.y, 0.0));
    return a.rg * w.x + b.rg * w.y + c.rg * w.z;
  }
  void main() {
    vec3 ray = vWorld - cameraPosition; float distanceToEye = length(ray);
    vec3 facet = normalize(cross(dFdx(vWorld), dFdy(vWorld))), smoothN = normalize(vNormalW);
    facet *= -sign(dot(facet, ray));
    // Fractured faces nearby, calm shapes far away.
    float closeUp = 1.0 - smoothstep(110.0, 480.0, distanceToEye);
    vec3 base = normalize(mix(smoothN, facet, .35 * closeUp));
    vec3 w = pow(abs(smoothN), vec3(5.0)); w /= w.x + w.y + w.z;
    vec3 slope = vec3(0.0);
    vec2 broad = wrapRock(vWorld * vec3(1.0, .7, 1.0) / 118.0, w, slope, 1.0), detail = wrapRock(vWorld / 31.0 + .37, w, slope, 1.5);
    #ifdef FINE_ROCK
      float fineFade = 1.0 - smoothstep(60.0, 230.0, distanceToEye);
      vec2 fine = wrapRock(vWorld / 7.7 + .71, w, slope, 1.2 * fineFade);
    #else
      vec2 fine = vec2(.5, 1.0); float fineFade = 0.0;
    #endif
    vec3 n = normalize(base - (slope - base * dot(slope, base)));

    float bed = vRock.x + (broad.r - .5) * 4.5 + (detail.r - .5) * 1.5;
    vec4 layer = texture2D(uBeds, vec2(bed / ${BED_PERIOD}.0, .5));
    float lamina = texture2D(uBeds, vec2(bed / 17.0 + .3, .5)).a;
    float steep = 1.0 - smoothstep(.50, .80, smoothN.y + (broad.r - .5) * .35);
    vec3 rock = layer.rgb * (.76 + .24 * lamina) * (.56 + .80 * broad.r);
    // Desert varnish runs down steep faces from the ledges above.
    float stain = texture2D(uRock, vec2((abs(smoothN.x) > abs(smoothN.z) ? vWorld.z : vWorld.x) / 47.0, vWorld.y / 260.0)).r;
    rock = mix(rock, rock * vec3(.50, .42, .37), smoothstep(.50, .74, stain) * steep * .7);
    vec3 scree = mix(vec3(.33,.235,.145), vec3(.47,.35,.225), detail.r) * (.82 + .36 * fine.r);
    vec3 albedo = mix(scree, rock, max(steep, .28));
    float cracks = mix(1.0, broad.g, .16 * steep) * mix(1.0, detail.g, .42 * steep) * mix(1.0, fine.g, .40 * fineFade);
    albedo *= .38 + .62 * cracks;
    albedo *= .86 + .28 * detail.r;

    // Tide line: dark wet rock, then a pale salt and barnacle band.
    float tide = vWorld.y + (detail.r - .5) * 1.5 + (broad.r - .5) * 1.2;
    float wet = 1.0 - smoothstep(.7, 1.7, tide), salt = smoothstep(1.5, 2.1, tide) * (1.0 - smoothstep(2.3, 4.2, tide));
    albedo = mix(albedo, vec3(.62,.56,.45) * (.7 + .5 * fine.r), salt * .32);
    albedo *= mix(vec3(1.0), vec3(.27,.27,.25), wet);

    float lit = max(dot(n, uSun), 0.0) * vRock.y, open = vRock.z * mix(.72, 1.0, cracks);
    vec3 fill = mix(vec3(.26,.21,.16), vec3(.36,.47,.62), .5 + .5 * n.y);
    // Broad glow from the bright horizon keeps shaded cliffs readable.
    fill += vec3(.30,.20,.10) * max(dot(n, normalize(vec3(uSun.x, .05, uSun.z))) * .5 + .5, 0.0);
    vec3 color = albedo * (vec3(2.9, 2.0, 1.12) * lit + fill * open * .95);
    color += vec3(1.0,.76,.45) * pow(max(dot(reflect(ray / distanceToEye, n), uSun), 0.0), 24.0) * wet * vRock.y * .14;
    // Broken water where the swell meets the rock.
    color = mix(color, vec3(.60,.68,.67), .8 * (1.0 - smoothstep(-.05, .42, vWorld.y + (detail.r - .5) * .6)));
    gl_FragColor = vec4(aerial(color, vWorld), 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;
const SURF_VERTEX = /* glsl */`
  attribute vec2 aSurf; varying vec2 vSurf; varying vec3 vWorld;
  void main() { vSurf = aSurf; vWorld = position; gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0); }
`;
const SURF_FRAGMENT = /* glsl */`
  uniform sampler2D uRock; uniform float uTime; varying vec2 vSurf; varying vec3 vWorld;
  #include <common>
  ${AIR_GLSL}
  void main() {
    float froth = texture2D(uRock, vWorld.xz / 19.0 + vec2(uTime * .006, -uTime * .004)).r;
    float lace = texture2D(uRock, vWorld.xz / 7.0 - vec2(uTime * .011, uTime * .007)).g;
    float swash = .5 + .5 * sin(uTime * .75 + vWorld.z * .07 + froth * 5.0);
    float reach = vSurf.x + (froth - .5) * .55;
    float wash = smoothstep(.22 + .24 * swash, .78, reach) * (.28 + .62 * (1.0 - lace)), line = smoothstep(.50, .68, reach) * (.62 + .38 * froth);
    float alpha = max(wash, line) * smoothstep(0.0, .25, vSurf.x) * .9;
    if (alpha < .015) discard;
    gl_FragColor = vec4(aerial(vec3(.74,.82,.80), vWorld), min(alpha, .85));
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

// ---- Build ------------------------------------------------------------------
export function createCoastline(THREE, {scene, channelAt, courseLength, sunDirection, zones = [], quality = 'high'}) {
  const high = quality !== 'mobile', land = createLandform({channelAt, courseLength, zones}), {beds} = land;
  const root = new THREE.Group(); root.name = 'Cinematic coastline';
  const sun = sunDirection.clone().normalize(), flat = Math.hypot(sun.x, sun.z), climb = sun.y / flat;
  const uniforms = {uTime: {value: 0}, uSun: {value: sun}, uRock: {value: createRockTexture(THREE, high ? 512 : 256)}, uBeds: {value: createBedTexture(THREE, beds)}};
  const rockMaterial = extra => new THREE.ShaderMaterial({uniforms, vertexShader: ROCK_VERTEX, fragmentShader: ROCK_FRAGMENT, defines: {...(high ? {FINE_ROCK: 1} : {}), ...extra}});
  const material = rockMaterial({}), stats = {triangles: 0, meshes: 0}, owned = [];
  const rasters = new Map([[-1, createRaster(land, -1)], [1, createRaster(land, 1)]]);

  /** Sunlight reaching a point, marched through this bank's own mountains. */
  function sunlight(side, x, y, z) {
    const raster = rasters.get(side); let clear = 1;
    for (let d = 7; d < 800; d *= 1.24) {
      const pz = z + sun.z / flat * d, px = x + sun.x / flat * d;
      const gap = y + 1.2 + climb * d - raster((px - channelAt(pz).center) * side, pz);
      clear = Math.min(clear, .5 + gap / (1.5 + d * .045)); if (clear <= 0) return 0;
    }
    return smooth(0, 1, clear);
  }
  function occlusion(side, x, y, z) {
    const raster = rasters.get(side), offset = (x - channelAt(z).center) * side; let blocked = 0;
    for (const [du, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { let angle = 0; for (const d of [6, 14, 34]) angle = Math.max(angle, (raster(offset + du * d, z + dz * d) - y) / d); blocked += Math.min(1, angle * .55); }
    return clamp(1 - .22 * blocked, .22, 1) * mix(.72, 1, smooth(-1, 9, y));
  }
  /** Regular grid of points -> shared attributes, cut into cullable pieces. */
  function addGrid(columns, rows, points, rock, flip, columnsPerPiece, name) {
    const normals = new Float32Array(points.length), cells = [];
    for (let i = 0; i < columns - 1; i++) for (let j = 0; j < rows - 1; j++) {
      const a = i * rows + j, b = a + 1, c = a + rows, d = c + 1;
      const tris = flip ? [a, c, b, b, c, d] : [a, b, c, b, d, c];
      for (let t = 0; t < 6; t += 3) {
        const p = tris[t] * 3, q = tris[t + 1] * 3, r = tris[t + 2] * 3;
        const ux = points[q] - points[p], uy = points[q + 1] - points[p + 1], uz = points[q + 2] - points[p + 2];
        const vx = points[r] - points[p], vy = points[r + 1] - points[p + 1], vz = points[r + 2] - points[p + 2];
        const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
        for (const k of [p, q, r]) { normals[k] += nx; normals[k + 1] += ny; normals[k + 2] += nz; }
      }
      (cells[Math.floor(i / columnsPerPiece)] ??= []).push(...tris);
    }
    for (let k = 0; k < normals.length; k += 3) { const l = Math.hypot(normals[k], normals[k + 1], normals[k + 2]) || 1; normals[k] /= l; normals[k + 1] /= l; normals[k + 2] /= l; }
    const position = new THREE.BufferAttribute(points, 3), normal = new THREE.BufferAttribute(normals, 3), aRock = new THREE.BufferAttribute(rock, 3), box = new THREE.Box3(), v = new THREE.Vector3(), made = [];
    for (const index of cells) {
      const geometry = new THREE.BufferGeometry(); geometry.setAttribute('position', position); geometry.setAttribute('normal', normal); geometry.setAttribute('aRock', aRock);
      geometry.setIndex(new THREE.BufferAttribute(new Uint32Array(index), 1));
      box.makeEmpty(); for (const i of index) box.expandByPoint(v.fromBufferAttribute(position, i));
      geometry.boundingBox = box.clone(); geometry.boundingSphere = box.getBoundingSphere(new THREE.Sphere());
      const mesh = new THREE.Mesh(geometry, material); mesh.name = name; mesh.matrixAutoUpdate = false; root.add(mesh); owned.push(geometry); made.push(mesh);
      stats.triangles += index.length / 3; stats.meshes++;
    }
    return made;
  }

  const waterlines = new Map();
  for (const side of [-1, 1]) {
    // Near bank: rows follow the profile's length, so cliffs get real detail.
    const step = high ? 3.4 : 5.6, rows = high ? 76 : 36, columns = Math.ceil((Z_START - Z_END) / step) + 1, dense = high ? 320 : 160;
    const points = new Float32Array(columns * rows * 3), rock = new Float32Array(columns * rows * 3), water = [];
    const pv = new Float32Array(dense), ph = new Float32Array(dense), length = new Float32Array(dense);
    for (let i = 0; i < columns; i++) {
      const z = Z_START - i * step, center = channelAt(z).center, shore = land.shoreline(side, z), limit = channelAt(z).halfWidth + SHORE_CLEARANCE;
      let shoreAt = -1;
      for (let k = 0; k < dense; k++) {
        pv[k] = NEAR_DEPTH * Math.pow(k / (dense - 1), 1.9); ph[k] = land.height(side, z, pv[k]);
        length[k] = k ? length[k - 1] + Math.hypot(pv[k] - pv[k - 1], ph[k] - ph[k - 1]) / (1 + pv[k] / 38) : 0;
        if (shoreAt < 0 && ph[k] > -.25) shoreAt = pv[k];
      }
      water.push({z, x: center + side * (shore + shoreAt), side});
      let k = 0;
      for (let j = 0; j < rows; j++) {
        const target = length[dense - 1] * j / (rows - 1); while (k < dense - 2 && length[k + 1] < target) k++;
        const t = clamp((target - length[k]) / (length[k + 1] - length[k] || 1), 0, 1), y = mix(ph[k], ph[k + 1], t), v = mix(pv[k], pv[k + 1], t);
        const bed = y + land.fold(side, z, v), cliff = smooth(.7, 2.4, (ph[k + 1] - ph[k]) / (pv[k + 1] - pv[k])) * smooth(1.5, 9, y) * (1 - land.pad(side, z));
        // Hard beds overhang, joints cut buttresses, blocks break the line.
        const push = cliff * ((beds.hardness(bed) - .35) * 2.1 + 5.2 * ridge(z / 29 + y * .01, y / 60 + side * 9) + 1.6 * noise(z / 12, y / 11));
        const offset = Math.max(limit, shore + v - push), x = center + side * offset, at = (i * rows + j) * 3;
        points[at] = x; points[at + 1] = y; points[at + 2] = z;
        rock[at] = bed; rock[at + 1] = sunlight(side, x, y, z); rock[at + 2] = occlusion(side, x, y, z);
      }
    }
    waterlines.set(side, water);
    addGrid(columns, rows, points, rock, side < 0, Math.round(170 / step), 'Coast');

    // Mountains behind the bank. Their first row tucks under the near mesh.
    const farStep = high ? 13 : 22, farColumns = Math.ceil((Z_START - Z_END) / farStep) + 1, farRows = high ? 34 : 20;
    const farPoints = new Float32Array(farColumns * farRows * 3), farRock = new Float32Array(farColumns * farRows * 3);
    for (let i = 0; i < farColumns; i++) for (let j = 0; j < farRows; j++) {
      const z = Z_START - i * farStep, v = NEAR_DEPTH - 6 + 830 * Math.pow(j / (farRows - 1), 1.25), at = (i * farRows + j) * 3;
      const x = channelAt(z).center + side * (land.shoreline(side, z) + v), y = land.height(side, z, v) - (j ? 0 : 7);
      farPoints[at] = x; farPoints[at + 1] = y; farPoints[at + 2] = z;
      farRock[at] = y + land.fold(side, z, v); farRock[at + 1] = sunlight(side, x, y, z); farRock[at + 2] = occlusion(side, x, y, z);
    }
    addGrid(farColumns, farRows, farPoints, farRock, side < 0, Math.round(520 / farStep), 'Ridge');
  }

  // Distant massif closing the view. Drawn straight after the sky and never
  // written to depth, so it cannot hide the harbour or any warning.
  const massif = new THREE.Group(); massif.name = 'Distant massif';
  { const columns = high ? 190 : 110, rows = 12, points = new Float32Array(columns * rows * 3), rock = new Float32Array(columns * rows * 3), center = channelAt(-courseLength).center;
    for (let i = 0; i < columns; i++) for (let j = 0; j < rows; j++) {
      const x = center - 1500 + 3000 * i / (columns - 1), deep = j / (rows - 1), at = (i * rows + j) * 3;
      const peaks = .16 + .84 * range(x / 430 + 3, deep * .8 + 2) * (.6 + .4 * range(x / 130, deep + 7.7)) + .05 * noise(x / 30, deep * 5);
      const y = SEA_FLOOR + 285 * smooth(0, .75, deep) * peaks * (.62 + .38 * smooth(60, 420, Math.abs(x - center - 90)));
      points[at] = x; points[at + 1] = y; points[at + 2] = -deep * 380;
      rock[at] = y + 30 * Math.sin(x / 260); rock[at + 1] = .5; rock[at + 2] = .9;
    }
    for (const mesh of addGrid(columns, rows, points, rock, true, columns, 'Massif')) {
      // No depth writes here, so paint the far rows first.
      const index = mesh.geometry.index, quads = Array.from({length: index.count / 6}, (_, q) => Array.from(index.array.subarray(q * 6, q * 6 + 6))).sort((a, b) => b[0] % rows - a[0] % rows); index.array.set(quads.flat());
      mesh.material = rockMaterial({}); mesh.material.depthWrite = false; mesh.renderOrder = -90; mesh.matrixAutoUpdate = true; mesh.frustumCulled = false; massif.add(mesh); } }
  root.add(massif);

  // Surf line where rock meets sea, at y=0, below every gameplay marker (y=.22+).
  const surfMaterial = new THREE.ShaderMaterial({uniforms, vertexShader: SURF_VERTEX, fragmentShader: SURF_FRAGMENT, transparent: true, depthWrite: false, side: THREE.DoubleSide});
  for (const side of [-1, 1]) {
    const line = waterlines.get(side), position = new Float32Array(line.length * 6), surf = new Float32Array(line.length * 4), index = [];
    line.forEach((p, i) => {
      const ch = channelAt(p.z), outer = Math.max(ch.halfWidth + 3.5, (p.x - ch.center) * side - 11 - 4 * noise(p.z / 23, side));
      position.set([ch.center + side * outer, 0, p.z, p.x + side * 1.6, 0, p.z], i * 6); surf.set([0, i, 1, i], i * 4);
      if (i) { const a = i * 2; index.push(a - 2, a - 1, a, a - 1, a + 1, a); }
    });
    const geometry = new THREE.BufferGeometry(); geometry.setAttribute('position', new THREE.BufferAttribute(position, 3)); geometry.setAttribute('aSurf', new THREE.BufferAttribute(surf, 2)); geometry.setIndex(index); geometry.computeBoundingSphere();
    const mesh = new THREE.Mesh(geometry, surfMaterial); mesh.name = 'Surf'; root.add(mesh); owned.push(geometry); stats.triangles += index.length / 3; stats.meshes++;
  }

  // Fallen blocks at the cliff foot and a few stacks inside the coves.
  const boulderMaterial = rockMaterial({BOULDER: 1}), random = randomStream(4127), shapes = high ? 4 : 2, perShape = high ? 110 : 70;
  for (let shape = 0; shape < shapes; shape++) {
    const geometry = new THREE.IcosahedronGeometry(1, high ? 2 : 1), p = geometry.attributes.position, v = new THREE.Vector3();
    const cuts = Array.from({length: 9}, () => [new THREE.Vector3(random() - .5, random() - .5, random() - .5).normalize(), .58 + random() * .26]);
    for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i); for (const [axis, depth] of cuts) { const over = v.dot(axis) - depth; if (over > 0) v.addScaledVector(axis, -over); } p.setXYZ(i, v.x, v.y, v.z); }
    geometry.computeVertexNormals();
    const mesh = new THREE.InstancedMesh(geometry, boulderMaterial, perShape), info = new Float32Array(perShape * 3), place = new THREE.Object3D();
    for (let i = 0; i < perShape; i++) {
      const side = random() < .5 ? -1 : 1, line = waterlines.get(side), spot = line[Math.floor(random() * line.length)], ch = channelAt(spot.z), shore = (spot.x - ch.center) * side;
      const roomy = shore - ch.halfWidth - SHORE_CLEARANCE, stack = roomy > 15 && random() < .22 && land.pad(side, spot.z) === 0;
      const size = stack ? 3.2 + random() * 3 : .7 + Math.pow(random(), 2.4) * 3.4, tall = stack ? 1.6 + random() * 1.3 : .7 + random() * .5;
      const reach = size * 1.35, offset = Math.max(ch.halfWidth + SHORE_CLEARANCE + reach, stack ? ch.halfWidth + SHORE_CLEARANCE + reach + random() * Math.max(0, roomy - 2 * reach) : shore - 2.5 + random() * 6);
      place.position.set(ch.center + side * offset, size * (stack ? .55 : .12), spot.z); place.rotation.set((random() - .5) * .5, random() * 6.283, (random() - .5) * .5); place.scale.set(size * (.8 + random() * .45), size * tall, size * (.8 + random() * .45)); place.updateMatrix();
      mesh.setMatrixAt(i, place.matrix); info.set([random() * BED_PERIOD, sunlight(side, place.position.x, size, spot.z), .85], i * 3);
    }
    geometry.setAttribute('aInstance', new THREE.InstancedBufferAttribute(info, 3)); mesh.name = 'Fallen blocks'; mesh.computeBoundingSphere(); root.add(mesh); owned.push(geometry);
    stats.triangles += p.count / 3 * perShape; stats.meshes++;
  }
  scene.add(root);

  return {root, stats, material, uniforms,
    update(time, camera) {
      uniforms.uTime.value = time;
      // Stay inside the camera's far plane until the real distance is shorter.
      massif.position.z = Math.max(-courseLength - 480, camera.position.z - 1760);
    },
    setEnabled(enabled) { root.visible = !!enabled; },
    dispose() {
      scene.remove(root); for (const geometry of owned) geometry.dispose(); for (const mesh of massif.children) mesh.material.dispose();
      for (const item of [material, surfMaterial, boulderMaterial, uniforms.uRock.value, uniforms.uBeds.value]) item.dispose();
    }};
}

/** Returns null in the classic look, and on localhost unless asked for; the original coast is then untouched. */
export function installCoastline(THREE, {legacy, look = 'classic', ...options}) {
  if (!coastlineRequested(globalThis.location, look)) return null;
  const review = look === 'review';
  const coast = createCoastline(THREE, options), followers = []; let cinematic = true;
  const show = value => { cinematic = !!value; coast.setEnabled(cinematic); for (const object of legacy) object.visible = !cinematic; for (const follow of followers) follow(cinematic); };
  if (review) globalThis.addEventListener?.('keydown', event => {
    if (event.key?.toLowerCase() !== 'c' || event.repeat || event.ctrlKey || event.metaKey || event.altKey || event.target?.closest?.('input,textarea')) return;
    show(!cinematic);
  });
  show(true);
  return Object.assign(coast, {show, attach(follow) { followers.push(follow); follow(cinematic); }, get cinematic() { return cinematic; }});
}
