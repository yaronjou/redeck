// Writes the iPhone 12 stand for the home page, so the page shows it without starting the geometry kernel.
import fs from 'node:fs';
import { load } from './lib.mjs';
import { meshOf } from '../src/stand/export.js';
const data = JSON.parse(fs.readFileSync(new URL('../src/data/phones.json', import.meta.url)));
const phone = data.complete.find((p) => p.id === (process.argv[2] || 'iphone-12')), k = await load(), r = k.build(phone, {}), p = r.p, F = r.matrices.face;
const parts = { body: r.body, frame: r.frame.transform(F), key: r.key.translate([p.sx, p.fh, 0]).transform(F), phone: r.phone.transform(F) };
const head = { size: p.size, place: { face: F, cx: p.phoneX + phone.len / 2, cy: p.portV, glass: -p.pd + phone.thk, L: phone.len, W: phone.wid, R: p.cornerR, activeL: phone.activeLen, activeW: phone.activeWid, F: p.F.noseH, depth: p.depth, w: p.w }, parts: {} };
const bufs = []; let at = 0;
for (const [n, m] of Object.entries(parts)) { const q = meshOf(m); head.parts[n] = [at, q.pos.length, at + q.pos.byteLength, q.tri.length]; bufs.push(Buffer.from(q.pos.buffer), Buffer.from(q.tri.buffer)); at += q.pos.byteLength + q.tri.byteLength; }
fs.writeFileSync(new URL('../public/models/hero.json', import.meta.url), JSON.stringify(head));
fs.writeFileSync(new URL('../public/models/hero.bin', import.meta.url), Buffer.concat(bufs));
console.log('hero', at, 'bytes');
