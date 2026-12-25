// Feeds the generator invented but realistic measurements for phones that a visitor measures, plus every option,
// and makes sure that each result is either correct or refused with a reason. No number here is a real phone's.
import fs from 'node:fs';
import { spawn } from 'node:child_process';
import { load, edgeTest } from './lib.mjs';
import { checkStand } from '../src/stand/check.js';
import { meshOf, stl } from '../src/stand/export.js';
import { phoneFromMeasures } from '../src/stand/measure.js';
import { PLUG_DEFAULT } from '../src/stand/derive.js';
// Runs on 6 processes
const N = 6, shard = process.argv[2] ? Number(process.argv[2]) : null;
if (shard === null) {
  const codes = await Promise.all(Array.from({ length: N }, (_, i) => new Promise((done) => spawn(process.execPath, [process.argv[1], String(i)], { stdio: 'inherit' }).on('exit', done))));
  process.exit(codes.some(Boolean) ? 1 : 0);
}
const data = JSON.parse(fs.readFileSync(new URL('../src/data/phones.json', import.meta.url)));
const k = await load();
let seed = 11; const rnd = (a, b) => { seed = (seed * 16807) % 2147483647; return a + (b - a) * seed / 2147483647; };
const pick = (l) => l[Math.floor(rnd(0, l.length))];
let good = 0, refused = {}, bad = 0;
for (let i = 0; i < 66; i++) {
  const b = data.partial[i % data.partial.length], R = rnd(4, 14);
  const from = rnd(48, 70), vf = rnd(20, 34), cam = pick([[4, 45, 4, 30], [9, 30, 0, b.wid], [3, 40, 3, 40]]);
  const v = { len: b.len, wid: b.wid, thk: b.thk, diag: (Math.hypot(b.len - 2 * R, b.wid - 2 * R) + 2 * R).toFixed(1), borderSide: rnd(1.6, 5).toFixed(1), borderEnd: rnd(1.6, 6).toFixed(1),
    btnFrom: from.toFixed(1), btnTo: (from + rnd(8, 14)).toFixed(1), btnProud: rnd(0.2, 0.7).toFixed(1), volEdge: pick(['same', 'other', 'none']), volFrom: vf.toFixed(1), volTo: (vf + 17).toFixed(1),
    camFrom: cam[0], camTo: cam[1], camEdgeFrom: cam[2], camEdgeTo: cam[3], camHigh: rnd(0.8, 5).toFixed(1), portBack: (b.thk / 2).toFixed(1) };
  const { phone, errors } = phoneFromMeasures(v, b);
  if (!phone) { bad++; console.log(b.name, 'form refused', errors); continue; }
  const cased = rnd(0, 1) < 0.5;
  const opt = { fit: pick(['tight', 'normal', 'loose']), caseT: cased ? rnd(0.8, 2.5) : 0, caseLip: cased ? rnd(0, 1.2) : 0, caseButton: cased ? rnd(0.2, 1.2) : 0,
    plug: { ...PLUG_DEFAULT, headW: rnd(10, 18), headH: rnd(15, 22), reach: rnd(7, 13), front: rnd(3, 4.6) } };
  if (i % N !== shard) continue;
  try {
    const r = k.build(phone, opt), parts = k.printable(r), c = checkStand(k.wasm, r, parts, { thorough: true });
    for (const m of Object.values(parts)) if (edgeTest(stl(meshOf(m), 'x')).bad) { c.ok = false; c.items.push({ id: 'stl', ok: false }); }
    if (c.ok) good++; else { bad++; console.log(b.name, c.items.filter((q) => !q.ok).map((q) => q.id + ' ' + q.value).join('; '), JSON.stringify({ ...opt, plug: undefined, vol: v.volEdge, cam, R: R.toFixed(1), btn: v.btnFrom, bs: v.borderSide, be: v.borderEnd })); }
  } catch (e) { if (e.code) refused[e.code] = (refused[e.code] || 0) + 1; else { bad++; console.log(b.name, 'CRASH', e.message); } }
}
console.log({ good, refused, bad });
process.exit(bad ? 1 : 0);
