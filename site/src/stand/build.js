// Builds the stand with a CSG kernel (Manifold). Runs the same in the browser and in Node.
import { derive } from './derive.js';

const DEG = Math.PI / 180;

export function makeBuilder(wasm) {
  const { Manifold, CrossSection, Mesh } = wasm;

  // ---- 2D helpers -------------------------------------------------------------------------
  const arc = (cx, cy, r, a0, a1, n) => Array.from({ length: n + 1 }, (_, i) => {
    const a = (a0 + ((a1 - a0) * i) / n) * DEG;
    return [cx + r * Math.cos(a), cy + r * Math.sin(a)];
  });
  const segs = (r) => Math.max(4, Math.min(24, Math.ceil(Math.sqrt(r) * 5)));
  // Corners in the order bottom-left, bottom-right, top-right, top-left
  const rrPts = (w, h, cx = 0, cy = 0, r = 0) => {
    const [a, b, c, d] = Array.isArray(r) ? r : [r, r, r, r];
    const x0 = cx - w / 2, x1 = cx + w / 2, y0 = cy - h / 2, y1 = cy + h / 2;
    const k = (x, y, q, s) => (q > 0 ? arc(x, y, q, s, s + 90, segs(q)) : [[x, y]]);
    return [...k(x0 + a, y0 + a, a, 180), ...k(x1 - b, y0 + b, b, 270), ...k(x1 - c, y1 - c, c, 0), ...k(x0 + d, y1 - d, d, 90)];
  };
  const poly = (pts) => {
    let area = 0;
    pts.forEach((p, i) => { const q = pts[(i + 1) % pts.length]; area += p[0] * q[1] - q[0] * p[1]; });
    return new CrossSection([area < 0 ? [...pts].reverse() : pts]);
  };
  const rr = (...a) => poly(rrPts(...a));
  const box = (x0, x1, y0, y1, r = 0) => rr(x1 - x0, y1 - y0, (x0 + x1) / 2, (y0 + y1) / 2, r);
  const disc = (d, x, y, n = 48) => poly(arc(x, y, d / 2, 0, 360, n).slice(0, -1));
  const stadium = (x, y0, y1, w) => poly([...arc(x, y1, w / 2, 0, 180, 14), ...arc(x, y0, w / 2, 180, 360, 14)]);

  // ---- placing sketches -------------------------------------------------------------------
  // Column-major 4x4 from an origin and three axes
  const mat = (o, x, y, z) => [...x, 0, ...y, 0, ...z, 0, ...o, 1];
  const frameOf = (p) => ({
    // z = 0 is the body's face, +z points at the viewer, x along the phone, y up the slope
    face: mat([0, 0, p.F.noseH], [1, 0, 0], [0, p.c, p.s], [0, -p.s, p.c]),
    faceInv: mat([0, -p.F.noseH * p.s, -p.F.noseH * p.c], [1, 0, 0], [0, p.c, -p.s], [0, p.s, p.c]),
  });
  const YZ = mat([0, 0, 0], [0, 1, 0], [0, 0, 1], [1, 0, 0]); // sketch (y,z), extrude along +x
  const XZ = mat([0, 0, 0], [1, 0, 0], [0, 0, 1], [0, -1, 0]); // sketch (x,z), extrude along -y
  const alongX = (cs, x0, x1) => cs.extrude(x1 - x0).transform(YZ).translate([x0, 0, 0]);
  const alongY = (cs, y0, y1) => cs.extrude(y1 - y0).transform(XZ).translate([0, y1, 0]);
  const alongZ = (cs, z0, z1) => cs.extrude(z1 - z0).translate([0, 0, z0]);
  const sub = (a, list) => Manifold.difference([a, ...list.filter(Boolean)]);

  // ---- the soft outer shape ---------------------------------------------------------------
  function profilePts(p, low, extendFace) {
    const { F, c, s, ty, tz, by, bz, depth, sweepR } = p;
    const cx = by + sweepR;
    const a1 = Math.atan2(F.tailH - bz, depth - cx) / DEG + 360;
    const sweep = arc(cx, bz, sweepR, 180, a1, 56);
    const front = extendFace
      ? [[0, low], [0, F.noseH + 8 / c], [ty - 8 * s, tz + 8 * c]]
      : [[0, low], [0, F.noseH], [ty, tz]];
    return [...front, ...sweep, [depth, low]];
  }

  // Cuts a rolling-ball round of radius r where the swept back meets the side walls.
  function rimCutter(p, profile, r) {
    const { w, fh, depth, c, s, F, cornerTop } = p;
    const inset = profile.offset(-r, 'Round', 2, 160).toPolygons()
      .reduce((a, b) => (Math.abs(area2(a)) > Math.abs(area2(b)) ? a : b)).map((q) => [q[0], q[1]]);
    if (area2(inset) < 0) inset.reverse();
    // Walk the inset outline from the crown down the sweep to the tail. At each point the side wall is
    // whichever is closer: the upper corner's cylinder (measured on the screen's plane) or the base's.
    const n = inset.length;
    const segN = inset.map((q, i) => { const e = inset[(i + 1) % n]; return norm2([e[1] - q[1], -(e[0] - q[0])]); });
    const vertN = inset.map((_, i) => norm2([segN[i][0] + segN[(i + n - 1) % n][0], segN[i][1] + segN[(i + n - 1) % n][1]]));
    const R1 = cornerTop, R2 = F.cornerBase;
    const vOf = (y, z) => y * c + (z - F.noseH) * s;
    const inRange = (q) => vOf(q[0], q[1]) < fh - r - 0.017 && q[0] < depth - r - 0.012 && q[0] > p.by - 2 * r && q[1] > 0;
    // The outline runs counter-clockwise, so the sweep comes up from the tail. Reverse it.
    let line = [];
    const startI = inset.findIndex((q, i) => inRange(q) && !inRange(inset[(i + n - 1) % n]));
    for (let k = -1; k <= n; k++) {
      const i = (startI + k + 2 * n) % n;
      line.push({ q: inset[i], nn: vertN[i] });
      if (k > 0 && !inRange(inset[i])) break;
    }
    line.reverse();
    const lerp = (a, e, u) => ({ q: [a.q[0] + (e.q[0] - a.q[0]) * u, a.q[1] + (e.q[1] - a.q[1]) * u], nn: norm2([a.nn[0] + (e.nn[0] - a.nn[0]) * u, a.nn[1] + (e.nn[1] - a.nn[1]) * u]) });
    const clipEnd = (good, badP) => { let lo = 0, hi = 1; for (let i = 0; i < 40; i++) { const u = (lo + hi) / 2; if (inRange(lerp(good, badP, u).q)) lo = u; else hi = u; } return lerp(good, badP, lo); };
    line[0] = clipEnd(line[1], line[0]);
    line[line.length - 1] = clipEnd(line[line.length - 2], line[line.length - 1]);
    const station = ({ q, nn }) => {
      const dv = Math.max(0, vOf(q[0], q[1]) - (fh - R1)), dy = Math.max(0, q[0] - (depth - R2));
      const x1 = w / 2 - R1 + Math.sqrt(Math.max(0, (R1 - r) ** 2 - dv * dv)), x2 = w / 2 - R2 + Math.sqrt(Math.max(0, (R2 - r) ** 2 - dy * dy));
      const a1 = Math.asin(Math.min(1, dv / (R1 - r))), a2 = Math.asin(Math.min(1, dy / (R2 - r)));
      const upper = x1 < x2;
      return { c: [Math.min(x1, x2), q[0], q[1]], upper, na: [0, ...nn], np: upper ? [Math.cos(a1), Math.sin(a1) * c, Math.sin(a1) * s] : [Math.cos(a2), Math.sin(a2), 0] };
    };
    const path = [];
    const far = (a, e) => Math.hypot(a.c[0] - e.c[0], a.c[1] - e.c[1], a.c[2] - e.c[2]);
    const walk = (a, e, sa, se, d) => {
      const turn = sa.np[0] * se.np[0] + sa.np[1] * se.np[1] + sa.np[2] * se.np[2];
      if (d < 12 && (far(sa, se) > 1.6 || turn < 0.994) && far(sa, se) > 0.02) { const m = lerp(a, e, 0.5), sm = station(m); walk(a, m, sa, sm, d + 1); walk(m, e, sm, se, d + 1); } else path.push(se);
    };
    path.push(station(line[0]));
    for (let i = 0; i + 1 < line.length; i++) walk(line[i], line[i + 1], station(line[i]), station(line[i + 1]), 0);
    const K = 8, G = 0.6;
    const ring = path.map(({ c: o, np, na }) => {
      const dot = Math.min(1, np[0] * na[0] + np[1] * na[1] + np[2] * na[2]);
      const th = Math.acos(dot);
      const at = (d, k) => [o[0] + d[0] * k, o[1] + d[1] * k, o[2] + d[2] * k];
      const pts = [];
      for (let j = 0; j <= K; j++) {
        const t = j / K;
        const f0 = th < 1e-4 ? 1 - t : Math.sin((1 - t) * th) / Math.sin(th);
        const f1 = th < 1e-4 ? t : Math.sin(t * th) / Math.sin(th);
        pts.push(at([np[0] * f0 + na[0] * f1, np[1] * f0 + na[1] * f1, np[2] * f0 + na[2] * f1], r));
      }
      const mid = [np[0] + na[0], np[1] + na[1], np[2] + na[2]];
      const l = Math.hypot(...mid);
      pts.push(at(na, r + G), at([mid[0] / l, mid[1] / l, mid[2] / l], r / Math.cos(th / 2) + G * 1.6), at(np, r + G));
      return pts;
    });
    const m = K + 4, verts = [], tris = [];
    ring.forEach((pts) => pts.forEach((v) => verts.push(...v)));
    for (let i = 0; i + 1 < ring.length; i++) for (let j = 0; j < m; j++) {
      const a = i * m + j, b = i * m + ((j + 1) % m), d = a + m, e = b + m;
      tris.push(a, d, b, b, d, e);
    }
    const tip = K + 2, last = (ring.length - 1) * m;
    for (let j = 0; j < m; j++) {
      const k = (j + 1) % m;
      if (j === tip || k === tip) continue;
      tris.push(tip, j, k);
      tris.push(last + tip, last + k, last + j);
    }
    let cutter = new Manifold(new Mesh({ numProp: 3, vertProperties: new Float32Array(verts), triVerts: new Uint32Array(tris) }));
    if (cutter.volume() < 0) {
      for (let i = 0; i < tris.length; i += 3) { const t = tris[i]; tris[i] = tris[i + 1]; tris[i + 1] = t; }
      cutter = new Manifold(new Mesh({ numProp: 3, vertProperties: new Float32Array(verts), triVerts: new Uint32Array(tris) }));
    }
    return cutter;
  }
  const area2 = (pts) => pts.reduce((a, q, i) => { const n = pts[(i + 1) % pts.length]; return a + q[0] * n[1] - n[0] * q[1]; }, 0) / 2;
  const norm2 = (v) => { const l = Math.hypot(v[0], v[1]) || 1; return [v[0] / l, v[1] / l]; };

  function outerShape(p) {
    const { w, depth, F, fh } = p, fr = frameOf(p);
    let prof = poly(profilePts(p, -15, true));
    prof = prof.offset(-F.profileRound, 'Miter', 4).offset(F.profileRound, 'Round', 2, 72);
    let s = alongX(prof, -w / 2, w / 2);
    s = s.intersect(alongZ(rr(w, depth, 0, depth / 2, F.cornerBase), 0, 400));
    s = s.intersect(alongZ(rr(w, fh + 200, 0, fh / 2 - 100, [0, 0, p.cornerTop, p.cornerTop]), -300, F.frameT).transform(fr.face));
    const rim = rimCutter(p, prof, F.soft);
    return sub(s, [rim, rim.mirror([1, 0, 0])]);
  }

  // ---- body -------------------------------------------------------------------------------
  function body(p, outer) {
    const { F, c, s, w, fh, pd, pl, pw, x0, xr, xm, y0, y1, plate, by, bz, sweepR, depth, portV, slotH, slotOut, hp, tongueV } = p;
    const fr = frameOf(p);
    const L = F.ledge;
    const onFace = (cs, d) => alongZ(cs, -d, 20).transform(fr.face);
    const shell = outer.subtract(alongZ(rr(500, 500), 0, 20).transform(fr.face));

    // Regions of the side view, for the hollow inside
    const cap = (v) => poly([[v * c - 60 * s, F.noseH + v * s + 60 * c], [v * c + 90 * s, F.noseH + v * s - 90 * c], [v * c + 90 * s + 150 * c, F.noseH + v * s - 90 * c + 150 * s], [v * c - 60 * s + 150 * c, F.noseH + v * s + 60 * c + 150 * s]]);
    const slab = poly([[-80 * c + plate * s, F.noseH - 80 * s - plate * c], [200 * c + plate * s, F.noseH + 200 * s - plate * c], [200 * c - 50 * s, F.noseH + 200 * s + 50 * c], [-80 * c - 50 * s, F.noseH - 80 * s + 50 * c]]);
    const ri = sweepR + F.wall;
    const ky = by + sweepR - ri * Math.SQRT1_2, kz = bz - ri * Math.SQRT1_2;
    const tail = poly([[ky, kz], [ky + 80, kz - 80], [ky + 80, kz + 80]]);
    const base = box(-200, 300, F.floorT - 60, F.floorT);
    const prof = poly(profilePts(p, -15, false));
    const room = CrossSection.difference([prof.offset(-F.wall, 'Miter', 4), cap(y1 - L), slab, tail, base]);
    const cavity = alongX(room, -(w / 2 - F.sideWall), w / 2 - F.sideWall);

    // Solid above the plug opening, so its upper edge is not a bridge
    const bayRoom = CrossSection.difference([
      prof.offset(-F.wall / 2, 'Miter', 4).intersect(cap(portV + slotH / 2)),
      cap(y1 - L + 1), box(depth - 12, depth + 48, -200, 200), slab, base]);
    const bay = alongX(bayRoom, xr - L, w / 2 - F.sideWall + 0.5);

    let b = Manifold.union([sub(shell, [cavity, alongZ(rr(w - 44, depth - 42, 0, depth / 2 - 1, 8), -0.5, F.floorT + 0.5)]), bay]);

    const cuts = [];
    cuts.push(onFace(rr(pl, pw, x0 + pl / 2, y0 + pw / 2, p.pocketR), pd));
    cuts.push(onFace(rr(pl - 2 * L, pw - 2 * L, x0 + pl / 2, y0 + pw / 2, 8), plate + 0.5));
    if (p.cam) cuts.push(onFace(box(p.cam.x0, p.cam.x1, p.cam.v0, p.cam.v1, p.cam.r.map((q) => Math.min(q, (p.cam.v1 - p.cam.v0) / 2 - 0.1, (p.cam.x1 - p.cam.x0) / 2 - 0.1))), p.cam.depth));
    if (p.lowerRelief) cuts.push(onFace(box(p.phoneX + p.lowerRelief[0], p.phoneX + p.lowerRelief[1], y0 - 1.5, y0 + 2.5, 0.8), pd));
    if (p.upperRelief) cuts.push(onFace(box(p.phoneX + p.upperRelief[0], p.phoneX + p.upperRelief[1], y1 - 2.5, y1 + 1.5, 0.8), pd));
    // Slot and groove for the printed side button
    cuts.push(onFace(box(p.sx - p.keyW / 2 - p.keyGap, p.sx + p.keyW / 2 + p.keyGap, y1 - 2, y1 + 28), F.keyDeep + p.keyGap));
    cuts.push(onFace(rr(p.keyW + 5, 2.6, p.sx, fh - 2.32), F.keyDeep + p.keyGap));
    // Nick to lift the frame
    cuts.push(onFace(rr(6, 10, w / 2 + 0.5, tongueV[1], 1), 1.2));
    // Slots and catches for the frame's tongues
    const tw = 2 * (pl / 2 + p.tongueOut) + 0.5;
    const slots = CrossSection.difference([rr(tw, 6.8, xm, tongueV[0]).add(rr(tw, 6.8, xm, tongueV[1])), rr(pl - 2, 2 * (tongueV[1] - portV) + 40, xm, portV)]);
    cuts.push(onFace(slots, 11.2));
    for (const tv of tongueV) for (const a of [-1, 1]) {
      const view = poly([[xm + a * (hp - 0.4), -7.8], [xm + a * (hp + 0.25), -7.8], [xm + a * (hp + 1.1), -8.5], [xm + a * (hp + 1.1), -9.4], [xm + a * (hp - 0.4), -10.8]]);
      cuts.push(alongY(view, tv - 3.4, tv + 3.4).transform(fr.face));
    }
    // Plug head, and the gap at the phone's end for the speaker and microphones
    cuts.push(onFace(box(xr - L - 1, xr + slotOut, portV - slotH / 2, portV + slotH / 2, [0, 3, 3, 0]), pd - p.caseT - p.phone.portZ + p.plug.headH - p.plug.front + 0.8));
    cuts.push(onFace(box(xr - 1.5, xr + 1.5, p.sound[0], p.sound[1], 0.8), pd));
    // Air outlets in the back
    const count = Math.floor((w - 59.2) / 10.4 + 1e-6) + 1;
    for (let i = 0; i < count; i++) cuts.push(alongY(stadium((i - (count - 1) / 2) * 10.4, 21, 30.5, 5), by - 6, by + 34));
    // Cable exit and strain relief
    const ex = p.exitX, ft = F.floorT;
    const tunnel = rr(F.exitW, 3, ex, ft + 1.5).add(disc(F.exitW, ex, ft + 3)).subtract(rr(60, 20, ex, ft - 10));
    cuts.push(alongY(tunnel, depth - 26, depth + 34));
    const ty = depth - 16;
    for (const d of [-5, 5]) cuts.push(alongZ(rr(2.4, 5, ex + d, ty, 0.6), -1, ft + 1));
    cuts.push(alongZ(rr(12.4, 5, ex, ty, 0.6), -1, 1.5));
    // Rubber feet
    for (const [fx, fy] of p.feet) cuts.push(alongZ(disc(F.footD + 0.6, fx, fy), -1, F.footRecess));
    return sub(b, cuts);
  }

  // ---- colour frame, in face coordinates ----------------------------------------------------
  function frame(p, outer) {
    const { F, s, c, w, fh } = p, fr = frameOf(p), T = F.frameT;
    let skin = outer.transform(fr.faceInv).trimByPlane([0, 0, 1], 0);
    // Outer edge, broken by 0.7 mm
    const outline = skin.slice(T - 1e-4).toPolygons().reduce((a, b) => (Math.abs(area2(a)) > Math.abs(area2(b)) ? a : b)).map((q) => [q[0], q[1]]);
    const k = 0.7;
    const top = new CrossSection([outline]).offset(-k, 'Miter', 4).toPolygons().flat().map((q) => [q[0], q[1], T]);
    const mid = [];
    const o2 = area2(outline) < 0 ? [...outline].reverse() : outline;
    o2.forEach((q, i) => {
      const a = o2[(i + o2.length - 1) % o2.length], b = o2[(i + 1) % o2.length];
      const nn = norm2([b[1] - a[1], -(b[0] - a[0])]);
      // Below the top corners the wall is upright on the desk, so it leans in the frame's own axes
      const lean = nn[1] < -0.01 ? -nn[1] * s : 0;
      mid.push([q[0] + nn[0] * lean * k, q[1] + nn[1] * lean * k, T - k * (1 - (lean / s) * (1 - c))]);
    });
    const low = skin.slice(1e-4).toPolygons().flat().map((q) => [q[0], q[1], 0]);
    skin = skin.intersect(Manifold.hull([...top, ...mid, ...low]));

    const cx = p.phoneX + p.phone.len / 2, cy = p.portV;
    const at = (grow, z) => rrPts(p.viewL + 2 * grow, p.viewW + 2 * grow, cx, cy, p.viewR + grow).map((q) => [q[0], q[1], z]);
    const view = alongZ(poly(rrPts(p.viewL, p.viewW, cx, cy, p.viewR)), -1, T + 1);
    const slope = Manifold.hull([...at(0, 0.6), ...at(2.2, T), ...at(2.2 + 1.375, T + 1)]);
    const headRoom = alongZ(rr(p.slotOut, p.slotH, p.xr + p.slotOut / 2 + 0.5, p.portV, 2), p.headRoomZ - 3, p.headRoomZ);
    const ring = sub(skin, [view, slope, headRoom]);

    const ox = p.xm - p.hp, tt = F.tongueT, bb = F.bump;
    const tv = poly([[ox, 0.01], [ox + tt, 0.01], [ox + tt, -10.6], [ox + 0.4, -10.6], [ox - bb, -9], [ox - bb, -8.6], [ox, -8.6 + bb]]);
    const left = Manifold.union(p.tongueV.map((v) => alongY(tv, v - 3, v + 3)));
    const right = left.translate([-p.xm, 0, 0]).mirror([1, 0, 0]).translate([p.xm, 0, 0]);
    return Manifold.union([ring, left, right]);
  }

  // ---- printed side button, in face coordinates (y = 0 is the outside of the body) ------------
  function key(p) {
    const r = p.keyReach, front = -0.15, back = -p.F.keyDeep;
    const shape = CrossSection.union([rr(p.keyW, r, 0, -r / 2), rr(p.keyW + 4.4, 1.2, 0, -2.12)]).subtract(disc(120, 0, 59.4, 720));
    const lead = alongX(poly([[-r - 1, front + 1], [-r - 1, front - 1.2 - 1], [-r, front - 1.2], [-r + 1.2, front], [-r + 1.2 + 1, front + 1]]), -60, 60);
    return alongZ(shape, back, front).subtract(lead);
  }

  function fitTest(p, bodyM) {
    const fr = frameOf(p);
    const mid = [p.xm, p.y0 + p.pw / 2];
    const Ro = Math.min(p.cornerTop, p.pocketR + 3.9), Ri = Math.max(2, Math.min(8, p.pocketR - 2.5));
    const keep = CrossSection.union([
      rr(p.pl + 7.8, p.pw + 7.8, ...mid, Ro).subtract(rr(p.pl - 5, p.pw - 5, ...mid, Ri)),
      rr(p.slotOut + 5, p.slotH + 6, p.xr + p.slotOut / 2 - 1.2, p.portV, 3),
      rr(p.keyW + 14, 9, p.sx, p.fh - 4.4)]);
    return bodyM.transform(fr.faceInv).trimByPlane([0, 0, 1], -12).intersect(alongZ(keep, -12.5, 1)).translate([0, 0, 12]);
  }

  // ---- things that are not printed: phone, plug. Used for the picture and the checks ----------
  function cornerCurve(phone) {
    return phone.corner && phone.corner.filter((q, i, a) => i === 0 || Math.hypot(q[0] - a[i - 1][0], q[1] - a[i - 1][1]) > 0.02);
  }
  // Phone at rest: on the lower edge of the pocket or centred. Face coordinates.
  function phoneModel(p, { grow = 0 } = {}) {
    const ph = p.phone, L = ph.len, W = ph.wid;
    let outline;
    const cc = cornerCurve(ph);
    if (cc) {
      const q = cc.map(([x, y]) => [L / 2 - y, W / 2 - x]);
      outline = poly(convex([[1, 1], [-1, 1], [1, -1], [-1, -1]].flatMap(([a, b]) => q.map(([x, y]) => [a * x, b * y]))));
    } else outline = rr(L, W, 0, 0, p.cornerR);
    if (grow) outline = outline.offset(grow, 'Round', 2, 48);
    const back = -p.pd + p.caseT;
    const cx = p.phoneX + L / 2, cy = p.portV;
    const soft = Math.min(0.9, ph.thk * 0.15);
    const slab = alongZ(outline.offset(-soft, 'Round', 2, 48), 0, ph.thk).add(alongZ(outline, soft, ph.thk - soft));
    const parts = [slab.translate([cx, cy, back])];
    const edge = (y, dir, b) => alongY(stadiumX(0, b.half, 2.6), 0, 1 + (b.proud || 0)).translate([p.phoneX + b.c, dir > 0 ? cy + W / 2 - 1 : cy - W / 2 - (b.proud || 0), back + (ph.btnZ ?? ph.thk / 2)]);
    parts.push(edge(0, 1, { c: ph.sideBtnC, half: ph.sideBtnHalf, proud: ph.sideBtnProud }));
    for (const b of ph.lowerButtons || []) parts.push(edge(0, -1, b));
    for (const b of ph.upperButtons || []) parts.push(edge(0, 1, b));
    if (ph.endBump) parts.push(alongZ(box(p.phoneX + L - 0.5, p.phoneX + L + ph.endBump[2], cy - W / 2 + ph.endBump[0], cy - W / 2 + ph.endBump[1]), back + 1.5, back + ph.thk - 1.5));
    let cam = null;
    if (ph.camTop0 != null) {
      cam = alongZ(box(p.phoneX + ph.camTop0, p.phoneX + ph.camTop1, cy + W / 2 - ph.camSide1, cy + W / 2 - ph.camSide0, Math.min(8, (ph.camSide1 - ph.camSide0) / 2 - 0.1, (ph.camTop1 - ph.camTop0) / 2 - 0.1)), back - ph.camLensH, back + 0.5).intersect(alongZ(outline.offset(-0.3, 'Round', 2, 48).translate([cx, cy]), back - 20, back + 5));
      parts.push(cam);
    }
    return Manifold.union(parts);
  }
  // Phone inside a plain case, for the collision check. The case is open at the screen, the camera and the plug.
  function caseModel(p, phoneM) {
    const ph = p.phone, t = p.caseT, o = p.options;
    const W = ph.wid + 2 * t, L = ph.len + 2 * t, back = -p.pd, cx = p.phoneX + ph.len / 2;
    const shell = alongZ(rr(L, W, cx, p.portV, p.cornerR + t), back, back + t + ph.thk + o.caseLip);
    const buttons = alongY(stadiumX(0, ph.sideBtnHalf, 2.6), 0, 1 + o.caseButton).translate([p.phoneX + ph.sideBtnC, p.portV + W / 2 - 1, back + t + ph.thk / 2]);
    const hole = alongZ(rr(p.viewL + 3, p.viewW + 3, cx, p.portV, 6), back + t + ph.thk, 5);
    const mouth = alongZ(rr(8, p.plug.headW + 1, p.phoneX + ph.len + t, p.portV), back - 1, 5);
    return Manifold.union([sub(shell, [hole, mouth]), buttons, phoneM]);
  }
  const stadiumX = (x, half, w) => rr(2 * half, w, x, 0, w / 2 - 0.01);
  const convex = (pts) => {
    const cs = CrossSection.hull([pts]).toPolygons()[0];
    return cs.map((q) => [q[0], q[1]]);
  };
  function plugModel(p) {
    const g = p.plug, px = p.phoneX + p.phone.len, z = -p.pd + p.caseT + p.phone.portZ;
    // sketch: x = across the phone's width, y = toward the screen
    const M = mat([px, p.portV, z], [0, 1, 0], [0, 0, 1], [1, 0, 0]);
    const boot = alongZ(rr(7.8, 4.7, 0, 0, 2.2), 0, 2);
    const head = alongZ(rr(g.headW, g.headH, 0, g.front - g.headH / 2, 3.5), 1.6, g.reach);
    const collar = alongZ(disc(6.3, 0, -g.drop), -3.6, 2);
    return Manifold.union([boot, head, collar]).transform(M);
  }

  function build(phone, options) {
    const p = derive(phone, options);
    p.feet = [[-1, 12], [1, 12], [-1, p.depth - 12], [1, p.depth - 12]].map(([k, y]) => [k * (p.w / 2 - 20), y]);
    const outer = outerShape(p);
    const bodyM = body(p, outer);
    const frameM = frame(p, outer);
    const keyM = key(p);
    const fit = fitTest(p, bodyM);
    const phoneM = phoneModel(p);
    return { p, matrices: frameOf(p), body: bodyM, frame: frameM, key: keyM, fitTest: fit, phone: phoneM, plug: plugModel(p), caseModel: p.caseT > 0 ? caseModel(p, phoneM) : null };
  }

  // Parts turned the way they lie on the printer
  function printable(r) {
    const { p } = r, T = p.F.frameT;
    return {
      fit_test: r.fitTest,
      color_frame: r.frame.rotate([0, 180, 0]).translate([0, 0, T]),
      side_button: r.key.rotate([0, 180, 0]).translate([0, 0, -0.15]),
      stand_body: r.body,
    };
  }

  return { build, printable, phoneModel, Manifold, CrossSection };
}
