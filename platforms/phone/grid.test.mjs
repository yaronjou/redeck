import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import vm from 'node:vm';

// Only the part that counts: the sizes, the packing and the grid of a page.
const src = fs.readFileSync(new URL('../../deck/Sources/redeck/web/deck.js', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const part = (a, b) => { const i = src.indexOf(a), j = src.indexOf(b, i); assert.ok(i > 0 && j > i, 'deck.js changed: ' + a); return src.slice(i, j); };
const PD = vm.runInNewContext(`(function () { var PD = { uid: function () { return 'new'; } }; function each(l, f) { for (var i = 0; i < l.length; i++) f(l[i], i); }
  ${part('  var PROFILES = PD.PROFILES', '  PD.SIZE_NAMES')} ${part('  PD.sizeOf = ', '  PD.saveLayout = ')} return PD; })()`);
const plain = x => JSON.parse(JSON.stringify(x)), apps = n => Array.from({ length: n }, (_, i) => ({ t: 'app', path: 'a' + i }));

test('a page has its own grid, else the one for all pages, else the usual one', () => {
  const dev = { density: 'comfortable', pages: [{ items: [] }, { items: [] }] }, g = i => plain(PD.gridOf('phone', dev, dev.pages[i]));
  assert.deepEqual(g(0), [7, 3]); PD.setGrid('phone', dev, dev.pages[0], [5, 2]); assert.deepEqual([g(0), g(1)], [[5, 2], [7, 3]]);
  PD.setGrid('phone', dev, dev.pages[1], [6, 2], true); assert.deepEqual([g(0), g(1)], [[6, 2], [6, 2]]);
  PD.setGrid('phone', dev, dev.pages[0], [99, 0]); assert.deepEqual(g(0), [10, 1]);
  for (const bad of [[0, 0], ['5', 2], [5], [5.5, 2], 'x', null]) { dev.pages[0].grid = bad; assert.deepEqual(g(0), [6, 2], 'ignores ' + JSON.stringify(bad)); }
});
test('a smaller grid and back again leaves everything where it was', () => {
  const items = apps(13); PD.pinAll(items, 7, 3); const before = plain(items);
  assert.equal(PD.pack(items, 5, 2).filter(p => p.overflow).length, 3); assert.deepEqual(plain(items), before);
  assert.deepEqual(plain(PD.pack(items, 7, 3).map(p => [p.c, p.r])), before.map(i => i.pos));
});
test('what does not fit moves to a new page with the same grid, and nothing is lost', () => {
  const dev = { density: 'comfortable', pages: [{ name: 'Games', icon: 'house', grid: [5, 2], items: apps(13) }, { name: 'Last', items: [] }] };
  PD.spill(dev, 0, PD.pack(dev.pages[0].items, 5, 2).filter(p => p.overflow).map(p => p.i));
  assert.deepEqual(plain(dev.pages.map(p => [p.name, p.items.length, p.grid || null])), [['Games', 10, [5, 2]], ['Games 2', 3, [5, 2]], ['Last', 0, null]]);
  assert.equal(new Set(dev.pages.flatMap(p => p.items.map(i => i.path))).size, 13);
});
