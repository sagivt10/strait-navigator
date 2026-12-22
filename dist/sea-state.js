/**
 * The state of the sea, as plain mathematics. One table of waves feeds both the
 * CPU sampler below and the GLSL that seaGLSL() writes, so the hull and the
 * drawn surface can never disagree.
 *
 * Pure: no Three.js, no clock, no randomness, no input. Height depends only on
 * position, voyage time and strength. The sampler uses nothing but + - * / and
 * floor, which every JavaScript engine must evaluate identically; Math.sin has
 * no such guarantee. Nothing in the simulation uses this module yet.
 *
 * Hooks for later milestones: exposure() is where zones, shoals and breakwaters
 * belong, and sampleSea() already returns slope and rise for floating objects,
 * piers and breaking waves.
 */
/** toward: travel direction in degrees. 0 goes with the ship (-Z), 90 goes to +X, 180 comes head-on. */
export const WAVES = Object.freeze([
  {length: 50, toward: 163, height: .74, peak: .22},   // main swell, off the port bow
  {length: 39, toward: 172, height: .34, peak: .20},   // close to it in length, so the two build and ease in sets
  {length: 27, toward: 126, height: .22, peak: .16},   // cross swell from port
  {length: 14.5, toward: 150, height: .115, peak: .12}, // wind sea
  {length: 8.5, toward: 186, height: .05, peak: .08},
].map(Object.freeze));
export const STRENGTHS = Object.freeze({calm: .6, standard: 1, rough: 1.4});
/** Game units per second squared; the original ocean's own waves imply the same value. */
export const SEA_GRAVITY = 4.9;
/** Distance run where each harbour stops sheltering the water, and how much is left inside. */
export const SHELTER = Object.freeze({leave: [15, 190], enter: [1520, 1735], inside: .14});

const TAU = Math.PI * 2, HALF = Math.PI / 2;
/** Sine from basic arithmetic only. Error below 1e-7. */
export function exactSin(x) {
  x -= TAU * Math.floor(x / TAU + .5);
  if (x > HALF) x = Math.PI - x; else if (x < -HALF) x = -Math.PI - x;
  const y = x * x; return x * (1 + y * (-1 / 6 + y * (1 / 120 + y * (-1 / 5040 + y * (1 / 362880 - y / 39916800)))));
}
const exactCos = x => exactSin(x + HALF);
const ease = (lo, hi, x) => { const t = Math.max(0, Math.min(1, (x - lo) / (hi - lo))); return t * t * (3 - 2 * t); };
/** Written out to a fixed number of digits so that both sides use the same constants. */
const fixed = x => Number(x.toFixed(7));
const TRAINS = WAVES.map(w => {
  const k = TAU / w.length, a = w.toward * Math.PI / 180;
  return Object.freeze({...w, kx: fixed(k * Math.sin(a)), kz: fixed(-k * Math.cos(a)), rate: fixed(Math.sqrt(SEA_GRAVITY * k)), from: w.length * 2.4, to: w.length * 6});
});
export const MAX_HEIGHT = TRAINS.reduce((sum, w) => sum + w.height * (1 + w.peak), 0);

export function exposure(z) {
  const run = -z, open = ease(...SHELTER.leave, run) * (1 - ease(...SHELTER.enter, run));
  return SHELTER.inside + (1 - SHELTER.inside) * open;
}
/** Phase of every wave at a voyage time, wrapped so the GPU keeps full precision. */
export function seaPhases(time, out = new Float32Array(TRAINS.length)) {
  TRAINS.forEach((w, i) => { const p = w.rate * time; out[i] = p - TAU * Math.floor(p / TAU); });
  return out;
}
/**
 * Height above the mean level, its slope, and how fast it rises at a fixed point.
 * distance: from the ship, to match how the drawn surface flattens far away.
 */
export function sampleSea(x, z, time, strength = 1, distance = 0, out = {}) {
  const power = strength * exposure(z); let height = 0, slopeX = 0, slopeZ = 0, rise = 0;
  for (const w of TRAINS) {
    const p = w.kx * x + w.kz * z - w.rate * time, size = w.height * power * (distance > w.from ? 1 - ease(w.from, w.to, distance) : 1);
    const turn = size * (exactCos(p) + 2 * w.peak * exactSin(2 * p));
    height += size * (exactSin(p) - w.peak * exactCos(2 * p)); slopeX += w.kx * turn; slopeZ += w.kz * turn; rise -= w.rate * turn;
  }
  out.height = height; out.slopeX = slopeX; out.slopeZ = slopeZ; out.rise = rise; return out;
}

const g = x => { const s = String(x); return /[.e]/.test(s) ? s : s + '.0'; };
/**
 * GLSL twin. oceanWave(p) keeps the original ocean's name and return value, so
 * existing vertex stages accept it. seaPixel(p, footprint) is the same sea for
 * shading: it keeps waves visible far beyond the moving mesh, and retires each
 * one only when it becomes smaller than a pixel.
 */
export function seaGLSL() {
  const each = write => TRAINS.map((w, i) => write(w, i)).join('\n');
  const term = (w, i, size) => `{ float a = dot(p, vec2(${g(w.kx)}, ${g(w.kz)})) - uPhase[${i}], s = ${g(w.height)} * ${size};
      sum += s * vec3(sin(a) - ${g(w.peak)} * cos(2.0 * a), vec2(${g(w.kx)}, ${g(w.kz)}) * (cos(a) + ${g(2 * w.peak)} * sin(2.0 * a))); }`;
  return /* glsl */`
  uniform float uTime; uniform vec2 uAnchor; uniform float uWaterLevel;
  uniform float uPhase[${TRAINS.length}]; uniform float uPower;
  float seaExposure(float z) {
    return ${g(SHELTER.inside)} + ${g(fixed(1 - SHELTER.inside))} * smoothstep(${SHELTER.leave.map(g)}, -z) * (1.0 - smoothstep(${SHELTER.enter.map(g)}, -z));
  }
  vec3 oceanWave(vec2 p) {
    vec3 sum = vec3(0.0); float d = length(p - uAnchor);
    ${each((w, i) => term(w, i, `(1.0 - smoothstep(${g(fixed(w.from))}, ${g(fixed(w.to))}, d))`))}
    return sum * uPower * seaExposure(p.y);
  }
  /** x: the tumbling lip of the larger waves, y: water they have just left behind. */
  vec2 seaCrests(vec2 p) {
    float a = dot(p, vec2(${g(TRAINS[0].kx)}, ${g(TRAINS[0].kz)})) - uPhase[0], b = dot(p, vec2(${g(TRAINS[1].kx)}, ${g(TRAINS[1].kz)})) - uPhase[1];
    return vec2(max(pow(.5 + .5 * sin(a - .10), 34.0), .75 * pow(.5 + .5 * sin(b - .10), 34.0)), max(pow(.5 + .5 * sin(a + .75), 5.0), .6 * pow(.5 + .5 * sin(b + .75), 5.0)));
  }
  vec3 seaPixel(vec2 p, float footprint) {
    vec3 sum = vec3(0.0);
    ${each((w, i) => term(w, i, `(1.0 - smoothstep(${g(fixed(w.length * .16))}, ${g(fixed(w.length * .5))}, footprint))`))}
    return sum * uPower * seaExposure(p.y);
  }
`;
}
