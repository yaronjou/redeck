import Module from 'manifold-3d';
import fs from 'node:fs';
import { makeBuilder } from '../src/stand/build.js';
export async function load() { const w = await Module(); w.setup(); return { wasm: w, ...makeBuilder(w) }; }
export function readSTL(file) {
  const d = fs.readFileSync(file), n = d.readUInt32LE(80), v = new Float32Array(n * 9);
  for (let i = 0; i < n; i++) for (let k = 0; k < 9; k++) v[i * 9 + k] = d.readFloatLE(84 + i * 50 + 12 + k * 4);
  return v;
}
export function toManifold(wasm, soup, tol = 1e-4) {
  const map = new Map(), verts = [], tris = [];
  for (let i = 0; i < soup.length; i += 3) {
    const key = [0, 1, 2].map((k) => Math.round(soup[i + k] / tol)).join();
    let id = map.get(key);
    if (id === undefined) { id = verts.length / 3; verts.push(soup[i], soup[i + 1], soup[i + 2]); map.set(key, id); }
    tris.push(id);
  }
  const t = []; for (let i = 0; i < tris.length; i += 3) if (tris[i] !== tris[i + 1] && tris[i + 1] !== tris[i + 2] && tris[i] !== tris[i + 2]) t.push(tris[i], tris[i + 1], tris[i + 2]);
  return new wasm.Manifold(new wasm.Mesh({ numProp: 3, vertProperties: new Float32Array(verts), triVerts: new Uint32Array(t) }));
}
// Independent test of a written STL: every edge must be shared by exactly two triangles, in opposite directions.
export function edgeTest(bytes) {
  const d = new DataView(bytes.buffer, bytes.byteOffset), n = d.getUint32(80, true), ids = new Map(), edges = new Map();
  let flat = 0;
  for (let i = 0; i < n; i++) {
    const v = [0, 1, 2].map((k) => { const key = [0, 1, 2].map((c) => d.getFloat32(84 + i * 50 + 12 + k * 12 + c * 4, true)).join(); if (!ids.has(key)) ids.set(key, ids.size); return ids.get(key); });
    if (v[0] === v[1] || v[1] === v[2] || v[0] === v[2]) { flat++; continue; }
    for (let k = 0; k < 3; k++) { const a = v[k], b = v[(k + 1) % 3], q = a < b ? `${a}_${b}` : `${b}_${a}`; const e = edges.get(q) || [0, 0]; e[a < b ? 0 : 1]++; edges.set(q, e); }
  }
  let bad = 0; for (const [a, b] of edges.values()) if (a !== b) bad++;
  return { triangles: n, bad, flat };
}
