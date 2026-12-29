/**
 * Smaller model downloads. Each <name>.glb has a packed copy, <name>.pmz (made by tools/pack-models.mjs), which is turned back into a
 * normal GLB in memory. Textures are byte-identical. If the browser cannot unpack, or a packed file is missing or damaged, the plain
 * .glb is loaded as before. Cosmetic only: it never touches the run.
 */
import {GLTFLoader} from './vendor/GLTFLoader.js';
const canUnpack = () => typeof DecompressionStream !== 'undefined' && !/[?&]pack=0/.test(globalThis.location?.search || '');

/** Packed bytes, already gunzipped (Uint8Array), to the ArrayBuffer of a GLB. */
export function unpack(src) {
  const dv = new DataView(src.buffer, src.byteOffset, src.byteLength), hl = dv.getUint32(0, true), head = JSON.parse(new TextDecoder().decode(src.subarray(4, 4 + hl)));
  const bin = head.views.reduce((a, v) => a + v[1], 0), out = new Uint8Array(28 + head.json + bin), o = new DataView(out.buffer); let p = 4 + hl, w = 28 + head.json;
  o.setUint32(0, 0x46546c67, true); o.setUint32(4, 2, true); o.setUint32(8, out.length, true); o.setUint32(12, head.json, true); o.setUint32(16, 0x4e4f534a, true);
  out.set(src.subarray(p, p + head.json), 20); p += head.json; o.setUint32(20 + head.json, bin, true); o.setUint32(24 + head.json, 0x004e4942, true);
  for (const [mode, len, st, lo, step] of head.views) {
    if (mode === 0) { out.set(src.subarray(p, p + len), w); p += len; } // as is
    else if (mode === 1 || mode === 2) { const n = len / st; for (let c = 0; c < st; c++) { let v = 0; for (let i = 0, d = w + c; i < n; i++, d += st) { v = mode === 2 ? (v + src[p++]) & 255 : src[p++]; out[d] = v; } } } // bytes grouped by position
    else if (mode === 3) { const n = len / st; let v = 0; for (let i = 0; i < n; i++) { let z = 0; for (let c = st - 1; c >= 0; c--) z = z * 256 + src[p + c * n + i]; v += z % 2 ? -(z + 1) / 2 : z / 2; if (st === 4) o.setUint32(w + i * 4, v, true); else o.setUint16(w + i * 2, v, true); } p += len; } // triangle indices
    else { const m = len / 4, n = m / st; for (let c = 0; c < st; c++) { let v = 0; for (let i = 0; i < n; i++) { const k = c * n + i, z = src[p + k] | (src[p + m + k] << 8); v = (v + (z & 1 ? -((z + 1) >> 1) : z >> 1)) & 0xffff; o.setFloat32(w + (i * st + c) * 4, lo[c] + v * step[c], true); } } p += m * 2; } // positions, normals, UVs
    w += len;
  }
  return out.buffer;
}

/**
 * Four small-screen models carry tangents that scene-assets.js throws away when it cuts the moving parts, so the packed copies leave them
 * out. GLTFLoader flips the normal map's Y when a file has no tangents; flipping it back keeps the picture exactly as it was.
 */
export function keepLook(gltf) {
  if (gltf.asset?.extras?.tangentsDropped) { const seen = new Set(); gltf.scene.traverse(o => { if (o.isMesh && o.material.normalScale && !seen.has(o.material)) { seen.add(o.material); o.material.normalScale.y *= -1; } }); }
  return gltf;
}

/** The game's GLTFLoader: loadAsync tries the packed copy first. */
export class PackedLoader extends GLTFLoader {
  async loadAsync(url, onProgress) {
    if (canUnpack() && url.endsWith('.glb')) try {
      const r = await fetch(url.replace(/\.glb$/, '.pmz')); if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const raw = new Uint8Array(await new Response(r.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer());
      return keepLook(await this.parseAsync(unpack(raw), url.slice(0, url.lastIndexOf('/') + 1)));
    } catch (error) { console.warn(`Packed copy of ${url} not used; loading the plain file.`, error); }
    return super.loadAsync(url, onProgress);
  }
}
