// Smaller downloads for the game's models, decoded in the browser by dist/model-pack.js back into a normal GLB.
//   node tools/pack-models.mjs <in.glb> [...]     writes <in>.pmz beside each input and prints sizes and the largest error
// Textures, bones, weights and triangles stay byte for byte. Positions and UVs are stored in 16 bits per axis across the mesh's own
// range (about 1/65,000 of its size), normals in 11 bits. Every file is decoded again here and the tool stops if anything else differs.
import fs from 'node:fs'; import zlib from 'node:zlib'; import path from 'node:path'; import assert from 'node:assert';
import { unpack } from '../dist/model-pack.js';
const CB = { 5120: 1, 5121: 1, 5122: 2, 5123: 2, 5125: 4, 5126: 4 }, NC = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 }, DENSE = 500;
const size = (b) => zlib.deflateRawSync(b, { level: 6 }).length;
const shuffle = (x, st, delta) => { const n = x.length / st, o = Buffer.alloc(x.length); for (let c = 0; c < st; c++) { let p = 0; for (let i = 0; i < n; i++) { const q = x[i * st + c]; o[c * n + i] = delta ? (q - p) & 255 : q; p = q; } } return o; };
const index = (x, cs) => { const n = x.length / cs, o = Buffer.alloc(x.length); let p = 0; for (let i = 0; i < n; i++) { const q = cs === 4 ? x.readUInt32LE(i * 4) : x.readUInt16LE(i * 2); let z = q - p; p = q; z = z >= 0 ? z * 2 : -z * 2 - 1; for (let c = 0; c < cs; c++) o[c * n + i] = Math.floor(z / 2 ** (8 * c)) & 255; } return o; };
function quant(x, nc, bits) { // Float32 → unsigned ints over each axis' own range, then delta (zigzag, 16 bit) and shuffle
  const f = new Float32Array(x.buffer.slice(x.byteOffset, x.byteOffset + x.length)), n = f.length / nc, lo = Array(nc).fill(Infinity), hi = Array(nc).fill(-Infinity), max = 2 ** bits - 1;
  for (let i = 0; i < f.length; i++) { const c = i % nc; lo[c] = Math.min(lo[c], f[i]); hi[c] = Math.max(hi[c], f[i]); }
  const o = Buffer.alloc(f.length * 2), step = lo.map((l, c) => (hi[c] - l) / max || 0);
  for (let c = 0; c < nc; c++) { let p = 0; for (let i = 0; i < n; i++) { const q = step[c] ? Math.round((f[i * nc + c] - lo[c]) / step[c]) : 0; let d = (q - p) & 0xffff; p = q; if (d > 32767) d -= 65536; const z = d >= 0 ? d * 2 : -d * 2 - 1, k = c * n + i; o[k] = z & 255; o[f.length + k] = z >> 8; } }
  return { o, lo, step }; }

const DROP = /^(patrol-vessel-v1-mobile|D01-drone-v1-mobile|T01-turret-v1-mobile|H03-crane-v1-mobile)/; // cutPart() in scene-assets.js discards these tangents
const EXACT = /^ship-v3/; // small flat-sided parts: exact is as small as rounded
function slim(glb) { // removes TANGENT and its data; everything else stays byte for byte
  const jl = glb.readUInt32LE(12), doc = JSON.parse(glb.subarray(20, 20 + jl)), bin = glb.subarray(28 + jl), dropA = new Set();
  for (const m of doc.meshes) for (const p of m.primitives) if (p.attributes.TANGENT != null) { dropA.add(p.attributes.TANGENT); delete p.attributes.TANGENT; } if (!dropA.size) return glb;
  const dropV = new Set([...dropA].map(a => doc.accessors[a].bufferView)); for (const [i, a] of doc.accessors.entries()) assert(dropA.has(i) || !dropV.has(a.bufferView), 'shared view');
  const out = [], mapV = new Map(), mapA = new Map(); let at = 0; doc.bufferViews = doc.bufferViews.filter((v, i) => { if (dropV.has(i)) return false; mapV.set(i, mapV.size); const s = v.byteOffset || 0, pad = (4 - at % 4) % 4; out.push(Buffer.alloc(pad), bin.subarray(s, s + v.byteLength)); at += pad; v.byteOffset = at; at += v.byteLength; return true; });
  doc.accessors = doc.accessors.filter((a, i) => { if (dropA.has(i)) return false; mapA.set(i, mapA.size); if (a.bufferView != null) a.bufferView = mapV.get(a.bufferView); return true; });
  for (const m of doc.meshes) for (const p of m.primitives) { for (const k in p.attributes) p.attributes[k] = mapA.get(p.attributes[k]); if (p.indices != null) p.indices = mapA.get(p.indices); } for (const i of doc.images || []) i.bufferView = mapV.get(i.bufferView); assert(!doc.animations && !doc.skins);
  out.push(Buffer.alloc((4 - at % 4) % 4)); at += (4 - at % 4) % 4; doc.buffers[0].byteLength = at; doc.asset.extras = { ...doc.asset.extras, tangentsDropped: true }; let text = JSON.stringify(doc); text += ' '.repeat((4 - Buffer.byteLength(text) % 4) % 4); const j = Buffer.from(text), h = Buffer.alloc(20), b = Buffer.alloc(8);
  h.writeUInt32LE(0x46546c67, 0); h.writeUInt32LE(2, 4); h.writeUInt32LE(28 + j.length + at, 8); h.writeUInt32LE(j.length, 12); h.writeUInt32LE(0x4e4f534a, 16); b.writeUInt32LE(at, 0); b.writeUInt32LE(0x004e4942, 4); return Buffer.concat([h, j, b, ...out]); }
let A = 0, B = 0;
for (const file of process.argv.slice(2)) {
  const whole = fs.readFileSync(file), glb = DROP.test(path.basename(file)) ? slim(whole) : whole, dense = EXACT.test(path.basename(file)) ? Infinity : DENSE, jl = glb.readUInt32LE(12), text = glb.subarray(20, 20 + jl), doc = JSON.parse(text), bin = glb.subarray(28 + jl); assert(doc.buffers.length === 1);
  const role = new Map(); for (const m of doc.meshes || []) for (const p of m.primitives) { if (p.indices != null) role.set(doc.accessors[p.indices].bufferView, 'INDEX'); for (const [k, a] of Object.entries(p.attributes)) { const acc = doc.accessors[a]; if (acc.count >= dense && acc.componentType === 5126 && !acc.sparse && !acc.byteOffset) role.set(acc.bufferView, k); } }
  const parts = [], views = []; let at = 0;
  for (const [k, v] of doc.bufferViews.entries()) { const s = v.byteOffset || 0; assert(s >= at, 'views must be in order'); if (s > at) { parts.push(bin.subarray(at, s)); views.push([0, s - at]); } at = s + v.byteLength;
    const x = bin.subarray(s, at), a = doc.accessors.find((q) => q.bufferView === k), r = role.get(k), cs = a && CB[a.componentType], st = v.byteStride || (a && cs * NC[a.type]); let best = [x, [0, x.length]];
    if (a && !v.byteStride && /^(POSITION|NORMAL|TEXCOORD_0)$/.test(r || '')) { const q = quant(x, NC[a.type], r === 'NORMAL' ? 11 : 16); best = [q.o, [4, x.length, NC[a.type], q.lo, q.step]]; }
    else if (a && x.length > 64 && x.length % st === 0) { const c = [[x, [0, x.length]], [shuffle(x, st, 0), [1, x.length, st]], [shuffle(x, st, 1), [2, x.length, st]]]; if (r === 'INDEX' && cs > 1) c.push([index(x, cs), [3, x.length, cs]]); best = c.map((e) => [size(e[0]), e]).sort((p, q) => p[0] - q[0])[0][1]; }
    parts.push(best[0]); views.push(best[1]); }
  if (at < bin.length) { parts.push(bin.subarray(at)); views.push([0, bin.length - at]); }
  const head = Buffer.from(JSON.stringify({ json: text.length, views })), len = Buffer.alloc(4); len.writeUInt32LE(head.length);
  const out = zlib.gzipSync(Buffer.concat([len, head, text, ...parts]), { level: 9 }); out[9] = 255; fs.writeFileSync(file.replace(/\.glb$/, '.pmz'), out);
  const back = Buffer.from(unpack(new Uint8Array(zlib.gunzipSync(out)))); assert(back.length === glb.length && back.subarray(0, 28 + jl).equals(glb.subarray(0, 28 + jl)), 'header changed');
  const err = {}; for (const [k, v] of doc.bufferViews.entries()) { const s = 28 + jl + (v.byteOffset || 0), p = glb.subarray(s, s + v.byteLength), q = back.subarray(s, s + v.byteLength), r = role.get(k);
    if (!p.equals(q)) { assert(/^(POSITION|NORMAL|TEXCOORD_0)$/.test(r || ''), 'view ' + k + ' changed'); let e = 0; for (let i = 0; i < p.length; i += 4) e = Math.max(e, Math.abs(p.readFloatLE(i) - q.readFloatLE(i))); err[r] = +Math.max(err[r] || 0, e).toExponential(1); assert(e < (r === 'NORMAL' ? 6e-4 : 5e-5), r + ' error too large'); } }
  A += whole.length; B += out.length; console.log(path.basename(file).padEnd(46), (whole.length / 1e6).toFixed(2), '→', (out.length / 1e6).toFixed(2), 'MB', Object.keys(err).length ? 'largest error ' + JSON.stringify(err) : 'byte-identical');
}
console.log('total', (A / 1e6).toFixed(1), '→', (B / 1e6).toFixed(1), 'MB');
