import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import vm from 'node:vm';
import { computer } from '../testhost/data.mjs';

function load(features) {
  const w = { document: { addEventListener() {}, hidden: true }, navigator: {}, location: { hash: '' }, history: { replaceState() {} }, localStorage: { getItem: () => null, setItem() {}, removeItem() {} }, setInterval() {}, setTimeout, console, PD: { api: {} } };
  w.window = w; vm.runInNewContext(fs.readFileSync(new URL('./src/client.js', import.meta.url), 'utf8'), w); w.DeckClient.info = { features }; return w.DeckClient;
}
const plain = x => JSON.parse(JSON.stringify(x)), names = L => L.devices.phone.pages.flatMap(p => p.items.map(i => i.a || i.w || i.name));

test('a computer that can do everything keeps the layout as it is', () => {
  const pc = computer('mac'), L = pc.layout(); assert.deepEqual(plain(load(pc.features).fit(L)), L);
});
test('what the computer cannot do is hidden and comes back when saving', () => {
  const pc = computer('windows'), L = pc.layout(), c = load(pc.features), shown = plain(c.fit(L));
  assert.ok(!names(shown).includes('focus')); assert.ok(names(shown).includes('calendar'), 'setup is shown, not hidden');
  assert.deepEqual(names(plain(c.unfit(shown))).sort(), names(L).sort());
});
test('a page that keeps only apps from other pages disappears too, whole', () => {
  const pc = computer('mac'), L = pc.layout(), f = { ...pc.features }; for (const n of ['mixer', 'volume', 'outputs', 'micmute']) delete f[n];
  const c = load(f), shown = plain(c.fit(L)); assert.ok(!shown.devices.phone.pages.some(p => p.id === 'audio')); assert.deepEqual(names(plain(c.unfit(shown))).sort(), names(L).sort());
});
test('a page with nothing left disappears and is saved again', () => {
  const pc = computer('mac'), L = pc.layout(), { sessions, usage, ...rest } = pc.features, c = load(rest), shown = plain(c.fit(L));
  assert.ok(!shown.devices.phone.pages.some(p => p.id === 'ai')); assert.deepEqual(plain(c.unfit(shown)).devices.phone.pages.map(p => p.id), L.devices.phone.pages.map(p => p.id));
});
