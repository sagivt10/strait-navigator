// Packed models: every .pmz decodes to its .glb (textures, triangles, bones and weights exactly; positions, normals and UVs within a
// hair), and the loader falls back to the plain file.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import zlib from 'node:zlib';
import {unpack, keepLook, PackedLoader} from './dist/model-pack.js';
import {MODELS} from './dist/scene-assets.js';
const read = b => { const n = b.readUInt32LE(12), doc = JSON.parse(b.subarray(20, 20 + n)), bin = b.subarray(28 + n); return {doc, view: i => { const v = doc.bufferViews[i]; return bin.subarray(v.byteOffset || 0, (v.byteOffset || 0) + v.byteLength); }}; };
const files = ['dist/ship-v3.glb', 'dist/captain-trump-v4.glb', ...Object.values(MODELS).flatMap(m => Object.values(m)).map(f => `dist/models/${f}`)]; let before = 0, after = 0, dropped = 0;
for (const file of files) {
  const whole = fs.readFileSync(file), packed = fs.readFileSync(file.replace(/\.glb$/, '.pmz')), a = read(whole), b = read(Buffer.from(unpack(new Uint8Array(zlib.gunzipSync(packed))))); before += whole.length; after += packed.length;
  assert.equal(a.doc.images?.length, b.doc.images?.length); (a.doc.images || []).forEach((im, i) => assert(a.view(im.bufferView).equals(b.view(b.doc.images[i].bufferView)), `${file}: texture ${i} changed`)); assert.deepEqual(a.doc.materials, b.doc.materials); assert.deepEqual(a.doc.nodes, b.doc.nodes);
  a.doc.meshes.forEach((m, i) => m.primitives.forEach((p, j) => { const q = b.doc.meshes[i].primitives[j], get = (x, k) => x.view(x.doc.accessors[k].bufferView);
    if (p.indices != null) assert(get(a, p.indices).equals(get(b, q.indices)), `${file}: triangles changed`);
    for (const [name, k] of Object.entries(p.attributes)) { if (name === 'TANGENT' && b.doc.asset.extras?.tangentsDropped) { assert(!('TANGENT' in q.attributes)); dropped++; continue; } const x = get(a, k), y = get(b, q.attributes[name]); if (x.equals(y)) continue;
      assert(['POSITION', 'NORMAL', 'TEXCOORD_0'].includes(name), `${file}: ${name} changed`); const limit = name === 'NORMAL' ? 6e-4 : 2e-5; for (let o = 0; o < x.length; o += 4) assert(Math.abs(x.readFloatLE(o) - y.readFloatLE(o)) < limit, `${file}: ${name} moved`); } }));
}
assert.equal(dropped, 4); assert(after < before * .72, 'packed copies are smaller');
const flat = {isMesh: true, material: {normalScale: {y: -1}}}, scene = {traverse: f => { f(flat); f(flat); }};
keepLook({scene, asset: {}}); assert.equal(flat.material.normalScale.y, -1); keepLook({scene, asset: {extras: {tangentsDropped: true}}}); assert.equal(flat.material.normalScale.y, 1, 'flipped back once, also for a shared material');
// Missing, damaged or unreadable: the plain file.
const realFetch = globalThis.fetch, warn = console.warn, plain = Object.getPrototypeOf(PackedLoader.prototype), realLoad = plain.loadAsync; console.warn = () => {};
try { plain.loadAsync = async url => `plain ${url}`; const loader = new PackedLoader();
  for (const reply of [async () => new Response('', {status: 404}), async () => new Response('not gzip'), async () => { throw new Error('offline'); }, async () => new Response(zlib.gzipSync(Buffer.from([255, 255, 0, 0, 1])))]) { globalThis.fetch = reply; assert.equal(await loader.loadAsync('./models/x.glb'), 'plain ./models/x.glb'); }
} finally { globalThis.fetch = realFetch; console.warn = warn; plain.loadAsync = realLoad; }
console.log(`PASS: ${files.length} packed models decode to the originals; ${(before / 1e6).toFixed(1)} → ${(after / 1e6).toFixed(1)} MB; missing or damaged copies fall back to the plain file`);
