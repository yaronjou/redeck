// The checks the site runs before it offers a download. "thorough" adds the slow ones (Node only).
const PETG = 1.27e-3; // g per mm3

function solidGrams(vol, infill, area, wallMm) {
  const skin = Math.min(vol, area * wallMm * 0.9);
  return (skin + (vol - skin) * infill) * PETG;
}

export function minWall(m, samples, limit = 4) {
  const g = m.getMesh(), V = g.vertProperties, T = g.triVerts, P = g.numProp;
  const n = T.length / 3, cum = new Float64Array(n), nor = [];
  const at = (i) => [V[i * P], V[i * P + 1], V[i * P + 2]];
  let total = 0;
  for (let i = 0; i < n; i++) {
    const [a, b, c] = [at(T[3 * i]), at(T[3 * i + 1]), at(T[3 * i + 2])];
    const u = b.map((q, k) => q - a[k]), v = c.map((q, k) => q - a[k]);
    const x = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    const l = Math.hypot(...x); total += l / 2; cum[i] = total; nor.push(l ? x.map((q) => q / l) : null);
  }
  let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  let best = { t: Infinity }; const thin = [];
  for (let s = 0; s < samples; s++) {
    const target = rnd() * total; let lo = 0, hi = n - 1;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (cum[mid] < target) lo = mid + 1; else hi = mid; }
    const nn = nor[lo]; if (!nn) continue;
    const [a, b, c] = [at(T[3 * lo]), at(T[3 * lo + 1]), at(T[3 * lo + 2])];
    let r1 = rnd(), r2 = rnd(); if (r1 + r2 > 1) { r1 = 1 - r1; r2 = 1 - r2; }
    const p = a.map((q, k) => q + r1 * (b[k] - q) + r2 * (c[k] - q));
    const o = p.map((q, k) => q - nn[k] * 0.01), e = p.map((q, k) => q - nn[k] * limit);
    const hits = m.rayCast(o, e);
    if (!hits.length) continue;
    const h = hits[0], d = h.distance <= 1.0001 && Math.hypot(...h.position.map((q, k) => q - o[k])) ;
    const t = Math.hypot(...h.position.map((q, k) => q - p[k]));
    // Only opposite faces count as a wall. A sloped face near an edge is not one.
    const facing = -(h.normal[0] * nn[0] + h.normal[1] * nn[1] + h.normal[2] * nn[2]);
    void d;
    if (facing > 0.9) { if (t < best.t) best = { t, p }; if (t < 1.15) thin.push([t, p]); }
  }
  return { ...best, thin };
}

export function checkStand(wasm, r, parts, { thorough = false, bed = 256 } = {}) {
  const { p } = r, items = [];
  const add = (id, ok, value) => items.push({ id, ok, value });
  const names = Object.keys(parts);
  for (const n of names) {
    const m = parts[n];
    add(`closed:${n}`, m.status() === 'NoError' && !m.isEmpty() && m.volume() > 0, m.status());
    const pieces = m.decompose().filter((q) => q.volume() > 0.01).length;
    add(`one-piece:${n}`, pieces === 1, pieces);
    const b = m.boundingBox();
    add(`on-bed:${n}`, Math.abs(b.min[2]) < 0.01, b.min[2].toFixed(3));
  }
  // Everything in the face's own coordinates
  const body = r.body.transform(r.matrices.faceInv);
  const key = r.key.translate([p.sx, p.fh, 0]);
  const vol = (a, b) => a.intersect(b).volume();
  const lim = 0.05;
  const pair = (id, a, b) => { const v = vol(a, b); add(id, v < lim, v.toFixed(2) + ' mm3'); };
  // With a case the phone model grows by the case, except at the screen side
  const phone = p.caseT > 0 ? r.caseModel : r.phone;
  const guest = phone.add(r.plug);
  pair('phone-in-body', phone, body);
  pair('plug-in-body', r.plug, body);
  pair('phone-in-frame', phone, r.frame);
  pair('plug-in-frame', r.plug, r.frame);
  pair('phone-in-key', phone, key);
  pair('key-in-body', key, body);
  pair('key-in-frame', key, r.frame);
  pair('frame-in-body', r.frame, body);
  const lifts = thorough ? [0.5, 1, 2, 3, 5, 8, 12, 18, 25, 40, 60] : [2, 8, 20];
  let worst = 0; for (const z of lifts) worst = Math.max(worst, vol(guest.translate([0, 0, z]), body));
  add('lift-out', worst < lim, worst.toFixed(2) + ' mm3');
  // The frame must not cover lit pixels, also when the phone sits at the top of its gap
  const spare = Math.min(p.mSide, p.mEnd + 0.4);
  add('screen-free', spare >= 0.3, spare.toFixed(2) + ' mm');
  const lip = Math.min(p.insetSide - p.mSide, p.insetEnd - p.mEnd);
  add('frame-holds-phone', lip >= 0.7, lip.toFixed(2) + ' mm over the phone');
  const sizes = names.map((n) => { const b = parts[n].boundingBox(); return [b.max[0] - b.min[0], b.max[1] - b.min[1], b.max[2] - b.min[2]]; });
  const maxSide = Math.max(...sizes.flat());
  add('fits-bed', maxSide <= bed, maxSide.toFixed(0) + ' mm');
  const grams = parts.stand_body.volume() ? solidGrams(parts.stand_body.volume(), 0.2, parts.stand_body.surfaceArea(), 1.6) : 0;
  // Pressing on the upper border, square to the screen: the stand turns about its back edge
  const phoneG = p.phone.len * p.phone.wid * p.phone.thk * 2.1e-3;
  const cy = (p.portV * p.c), feetBack = p.depth - 12, g = 9.81e-3;
  const hold = (grams * (feetBack - p.depth * 0.42) + phoneG * (feetBack - cy)) * g;
  const topV = p.fh - 2, ay = topV * p.c, az = p.F.noseH + topV * p.s;
  const lever = az * p.s - (feetBack - ay) * p.c; // moment arm of a push along the face's inward normal
  const tipN = lever > 0 ? hold / lever : 99;
  add('stable', tipN >= 6, tipN.toFixed(1) + ' N');
  let walls = [];
  if (thorough) {
    for (const n of ['stand_body', 'color_frame', 'side_button']) {
      const w = minWall(parts[n], n === 'stand_body' ? 30000 : 8000);
      walls.push(w.t);
      const need = n === 'color_frame' ? 0.55 : 0.85;
      add(`wall:${n}`, w.t >= need, `${w.t.toFixed(2)} mm at ${w.p?.map((v) => v.toFixed(1))}`);
    }
  }
  return { ok: items.every((i) => i.ok), items, minWall: walls, tipN, grams, maxSide };
}
