// Builds every phone in the list and checks each file. Exit code 1 when anything fails.
import fs from 'node:fs';
import { load, edgeTest } from './lib.mjs';
import { meshOf, stl } from '../src/stand/export.js';
import { checkStand } from '../src/stand/check.js';
import { cornerRadius } from '../src/stand/derive.js';
const data = JSON.parse(fs.readFileSync(new URL('../src/data/phones.json', import.meta.url)));
// node tools/check-all.mjs [name filter] [--case] ; runs on 5 processes when no filter is given
import { spawn } from 'node:child_process';
const args = process.argv.slice(2), flag = (n) => args.find((a) => a.startsWith(n));
const withCase = !!flag('--case'), only = args.find((a) => !a.startsWith('--')), shard = flag('--shard');
if (!only && !shard) {
  const codes = await Promise.all([0, 1, 2, 3, 4].map((i) => new Promise((done) => spawn(process.execPath, [process.argv[1], `--shard=${i}`, ...(withCase ? ['--case'] : [])], { stdio: 'inherit' }).on('exit', done))));
  process.exit(codes.some(Boolean) ? 1 : 0);
}
const mine = shard ? data.complete.filter((_, i) => i % 5 === Number(shard.split('=')[1])) : data.complete.filter((p) => p.id.includes(only));
const k = await load();
let bad = 0;
const rows = [];
for (const phone of mine) {
  for (const [label, opt] of [['bare', {}], ['case', { caseT: 1.5, caseLip: 0.8, caseButton: 0.8 }]]) {
    if (label === 'case' && !withCase) continue;
    let line;
    try {
      const r = k.build(phone, opt), parts = k.printable(r);
      const c = checkStand(k.wasm, r, parts, { thorough: true });
      for (const [n, m] of Object.entries(parts)) { const e = edgeTest(stl(meshOf(m), n)); if (e.bad) { c.ok = false; c.items.push({ id: `stl:${n}`, ok: false, value: `${e.bad} open edges of ${e.triangles} triangles` }); } }
      if (!c.ok) bad++;
      line = [phone.id.padEnd(26), label, 'R', cornerRadius(phone).toFixed(1), r.p.size ? [r.p.size.width, r.p.size.depth, r.p.size.height].map((v) => v.toFixed(0)).join('x') : '', 'wall', c.minWall.map((q) => q.toFixed(2)).join('/'), 'tip', c.tipN.toFixed(1), 'g', c.grams.toFixed(0), c.ok ? 'OK' : 'FAIL ' + c.items.filter((i) => !i.ok).map((i) => `${i.id}: ${i.value}`).join('; ')].join(' ');
    } catch (e) { bad++; line = `${phone.id} ${label} ERROR ${e.code || ''} ${e.message || e}`; }
    rows.push(line); console.log(line);
  }
}
console.log(bad ? `${bad} FAILED` : `all ${rows.length} passed`);
process.exit(bad ? 1 : 0);
