// Builds and checks the stand away from the page's own thread.
import Module from 'manifold-3d';
import wasmUrl from 'manifold-3d/manifold.wasm?url';
import { makeBuilder } from './build.js';
import { checkStand } from './check.js';
import { meshOf } from './export.js';

let kit = null, uses = 0;
async function kernel() {
  // A fresh kernel now and then gives back the memory of earlier builds.
  if (!kit || uses > 14) {
    const wasm = await Module({ locateFile: () => wasmUrl });
    wasm.setup(); uses = 0;
    kit = { wasm, ...makeBuilder(wasm) };
  }
  uses++;
  return kit;
}

self.onmessage = async ({ data }) => {
  const { job, phone, options } = data;
  try {
    const k = await kernel(), t0 = performance.now();
    const r = k.build(phone, options), parts = k.printable(r), p = r.p;
    const check = checkStand(k.wasm, r, parts);
    const face = r.matrices.face;
    const scene = {
      body: meshOf(r.body), frame: meshOf(r.frame.transform(face)), key: meshOf(r.key.translate([p.sx, p.fh, 0]).transform(face)),
      phone: meshOf(r.phone.transform(face)),
    };
    const files = Object.fromEntries(Object.entries(parts).map(([n, m]) => [n, meshOf(m)]));
    const sizes = Object.fromEntries(Object.entries(parts).map(([n, m]) => { const b = m.boundingBox(); return [n, b.max.map((v, i) => v - b.min[i])]; }));
    const grams = Object.fromEntries(Object.entries(parts).map(([n, m]) => {
      const infill = { fit_test: 0.15, stand_body: 0.2 }[n] ?? 1, wall = n === 'fit_test' ? 1.2 : 1.6;
      const v = m.volume(), skin = Math.min(v, m.surfaceArea() * wall * 0.62);
      return [n, (skin + (v - skin) * infill) * 1.27e-3];
    }));
    const size = p.size;
    const place = { face, cx: p.phoneX + phone.len / 2, cy: p.portV, glass: -p.pd + p.caseT + phone.thk, L: phone.len, W: phone.wid, R: p.cornerR,
      activeL: phone.homeFromBottom != null ? phone.activeLen : phone.len - 2 * p.insetEnd, activeW: phone.activeWid, F: p.F.noseH, depth: p.depth, w: p.w };
    const moves = Object.values({ ...scene, ...files }).flatMap((m) => [m.pos.buffer, m.tri.buffer]);
    self.postMessage({ job, ok: true, ms: performance.now() - t0, scene, files, sizes, grams, size, place, check }, moves);
  } catch (e) {
    self.postMessage({ job, ok: false, code: e.code || 'failed', message: String(e.message || e) });
  }
};
