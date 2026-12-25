// Rebuilds the original iPhone 12 stand and measures the difference to the original STL files.
import { load, readSTL, toManifold } from './lib.mjs';
import { REF12 } from './iphone12-ref.mjs';
const dir = process.argv[2] || '../stand/two-part-u-cable/print';
const k = await load();
const t0 = Date.now();
const r = k.build(REF12);
const parts = k.printable(r);
console.log('built in', Date.now() - t0, 'ms');
for (const [name, m] of Object.entries(parts)) {
  const ref = toManifold(k.wasm, readSTL(`${dir}/${name}.stl`));
  const bb = (x) => { const b = x.boundingBox(); return b.max.map((v, i) => v - b.min[i]); };
  const B = m.boundingBox(), R = ref.boundingBox();
  const mm = m.translate(R.min.map((v, i) => (R.max[i] + v) / 2 - (B.max[i] + B.min[i]) / 2));
  const extra = mm.subtract(ref), missing = ref.subtract(mm);
  console.log(name.padEnd(12), 'ref', ref.status(), 'mine', m.status(), 'size', bb(m).map((v) => v.toFixed(3)).join(' x '), '| ref', bb(ref).map((v) => v.toFixed(3)).join(' x '),
    '| vol', m.volume().toFixed(0), 'ref', ref.volume().toFixed(0), '| extra', extra.volume().toFixed(1), 'missing', missing.volume().toFixed(1));
  const show = (d, l) => d.decompose().map((x) => ({ v: x.volume(), b: x.boundingBox() })).sort((a, b) => b.v - a.v).slice(0, 6).forEach((q) => q.v > 2 && console.log('   ', l, q.v.toFixed(1), q.b.min.map((v) => v.toFixed(1)).join(','), '..', q.b.max.map((v) => v.toFixed(1)).join(',')));
  show(extra, 'extra'); show(missing, 'missing');
}
