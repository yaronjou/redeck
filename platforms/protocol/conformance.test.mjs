// The contract every host must keep. Without arguments it starts the test host in this folder. The Windows server with a computer that
// controls nothing: REDECK_RUN=windows/TestHost/bin/Debug/net10.0/TestHost.dll node --test protocol/*.test.mjs. Against another host:
//   REDECK_HOST=192.168.1.20:8190 REDECK_CA=ca.pem REDECK_SECRET=<what follows #pair= in the code> node --test protocol/*.test.mjs
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import https from 'node:https';
import os from 'node:os';
import path from 'node:path';
import readline from 'node:readline';
import { after, before, test } from 'node:test';
import { createHost, isHome } from '../testhost/host.mjs';

const V1 = JSON.parse(fs.readFileSync(new URL('./v1.json', import.meta.url), 'utf8')), outside = process.env.REDECK_HOST, dll = process.env.REDECK_RUN;
let own, at, ca, token, info, dir;

function call(m, p, { body, auth = token, headers = {}, raw } = {}) {
  return new Promise((done, fail) => {
    const data = raw ?? (body === undefined ? undefined : JSON.stringify(body));
    const r = https.request({ host: at.host, port: at.port, method: m, path: p, ca, agent: false, servername: /^[\d.]+$/.test(at.host) ? '' : at.host, checkServerIdentity: () => undefined, headers: { ...(auth && { Authorization: `Bearer ${auth}` }), ...(data !== undefined && { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(data) }), ...headers } }, res => {
      const parts = [];
      res.on('data', c => parts.push(c)); res.on('end', () => { const b = Buffer.concat(parts); let json; try { json = JSON.parse(b); } catch {} done({ status: res.statusCode, json, type: res.headers['content-type'], cookie: res.headers['set-cookie']?.[0] }); });
    });
    r.on('error', fail); r.end(data);
  });
}

/** The C# server as its own program, told what to do through its standard input. */
async function program() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'redeck-test-')), port = 20000 + Math.floor(Math.random() * 10000) * 2, p = spawn('dotnet', [dll, dir, port], { stdio: ['pipe', 'pipe', 'inherit'] });
  const lines = readline.createInterface({ input: p.stdout })[Symbol.asyncIterator](), next = async () => (await lines.next()).value, say = l => { p.stdin.write(l + '\n'); return next(); };
  assert.equal(await next(), 'ready');
  return { dir, port, ca: fs.readFileSync(path.join(dir, 'ca.pem')), openPairing: s => say(`pair ${s ?? ''}`.trim()), lock: v => say(v ? 'lock' : 'unlock'), from: a => say('from ' + a), editor: () => say('editor'), stop: () => { p.kill('SIGKILL'); lines.return?.(); fs.rmSync(dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 }); } };
}

before(async () => {
  let secret;
  if (outside) { const [host, port] = outside.split(':'); at = { host, port: +port }; ca = fs.readFileSync(process.env.REDECK_CA); secret = process.env.REDECK_SECRET; }
  else if (dll) {
    own = await program(); ca = own.ca; at = { host: '127.0.0.1', port: own.port }; secret = await own.openPairing();
  } else {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'redeck-test-')); own = createHost({ dir }); own.lock = v => { own.computer.state.locked = v; };
    await new Promise(r => own.server.listen(0, '127.0.0.1', r)); at = { host: '127.0.0.1', port: own.server.address().port }; ca = own.ca; secret = own.openPairing();
  }
  const r = await call('POST', '/v1/pair', { auth: null, body: { secret, name: 'Test phone', model: 'test' } });
  assert.equal(r.status, 200); token = r.json.token; assert.match(token, /^[\w-]{43}$/);
  info = (await call('GET', '/v1/info')).json;
  const again = await call('POST', '/v1/pair', { auth: null, body: { secret, name: 'Second' } });
  assert.equal(again.status, 403, 'a pairing code works once');
});
after(() => { own?.stop?.(); own?.server?.close(); own?.server?.closeAllConnections(); if (dir) fs.rmSync(dir, { recursive: true }); });

test('hello tells versions and nothing personal', async () => {
  const r = await call('GET', '/v1/hello', { auth: null });
  assert.deepEqual(Object.keys(r.json).sort(), ['id', 'pairing', 'protocol']); assert.ok(r.json.protocol.min <= 1 && r.json.protocol.max >= 1);
});
test('every other route needs a paired phone', async () => {
  for (const r of V1.routes.filter(r => !r.open)) for (const auth of [null, 'x'.repeat(43)]) assert.equal((await call(r.m, r.p, { auth })).status, 401, `${r.m} ${r.p}`);
});
test('the access code is not accepted in the address', async () => assert.equal((await call('GET', `/v1/state?k=${token}&token=${token}`, { auth: null })).status, 401));
test('other pages and other names are refused', async () => {
  assert.equal((await call('GET', '/v1/state', { headers: { Origin: 'https://example.com' } })).status, 403);
  assert.equal((await call('GET', '/v1/state', { headers: { Host: 'example.com' } })).status, 403);
  assert.equal((await call('GET', '/v1/state', { headers: { Origin: `https://${at.host}:${at.port}` } })).status, 200);
});
test('the cookie opens pictures and nothing else', async () => {
  const c = (await call('GET', '/v1/info')).cookie; for (const a of [/httponly/i, /samesite=strict/i, /secure/i]) assert.match(c, a);
  const headers = { Cookie: c.split(';')[0] };
  assert.equal((await call('GET', '/v1/state', { auth: null, headers })).status, 401);
  assert.equal((await call('POST', '/v1/control', { auth: null, headers, body: { cmd: 'dark' } })).status, 401);
  assert.notEqual((await call('GET', '/v1/icon?id=x', { auth: null, headers })).status, 401);
});
test('info lists known features with a known state', () => {
  assert.ok(['macos', 'windows', 'linux'].includes(info.host.os));
  for (const [f, v] of Object.entries(info.features)) { assert.ok(f in V1.features, f); assert.ok(v.state in V1.states, f); if (v.state !== 'on') assert.ok(v.reason, `${f} needs a reason`); }
});
test('a feature that is not on answers no-feature', async () => {
  for (const r of V1.routes.filter(r => r.m === 'GET' && r.feature && !r.query)) {
    const x = await call('GET', r.p); if (info.features[r.feature]?.state === 'on') assert.equal(x.status, 200, r.p); else assert.equal(x.json.error.code, 'no-feature', r.p);
  }
});
test('state has the fields every phone needs', async () => {
  const s = (await call('GET', '/v1/state')).json;
  assert.equal(typeof s.now, 'number'); assert.equal(typeof s.zone, 'number'); assert.equal(typeof s.locked, 'boolean'); assert.equal(typeof s.layout, 'number');
});
test('wrong requests are refused, not guessed', async () => {
  assert.equal((await call('POST', '/v1/control', { body: { cmd: 'type', value: 1 } })).status, 400);
  assert.equal((await call('POST', '/v1/control', { raw: '{"cmd":' })).status, 400);
  assert.equal((await call('POST', '/v1/control', { raw: '[]' })).status, 400);
  assert.equal((await call('GET', '/v1/input')).status, 404);
  assert.equal((await call('PUT', '/v1/state', { body: {} })).status, 405);
  assert.equal((await call('PUT', '/v1/layout', { raw: JSON.stringify({ devices: {}, x: 'a'.repeat(V1.limits.bodyBytes) }) })).status, 413);
});
test('only known apps open', async t => { if (info.features.apps?.state !== 'on') return t.skip(); assert.equal((await call('POST', '/v1/launch', { body: { id: '/bin/sh' } })).status, 404); });

const mine = { skip: outside ? 'needs the test host' : false };
test('a locked computer shows nothing private and refuses actions', mine, async () => {
  await own.lock(true);
  try {
    const s = (await call('GET', '/v1/state')).json;
    assert.deepEqual(Object.keys(s).sort(), [...V1.lockedState].sort());
    for (const r of V1.routes.filter(r => !r.open && r.whenLocked !== true)) {
      const body = r.body && Object.fromEntries(Object.entries(r.body).filter(([, v]) => !String(v).endsWith('?')).map(([k, v]) => [k, Array.isArray(v) ? v[0] : { string: 'x', number: 1, boolean: true, object: {} }[v]]));
      const x = await call(r.m, r.p + (r.query?.id ? '?id=x' : ''), { body }); assert.equal(x.status, 423, `${r.m} ${r.p}`);
    }
    assert.equal((await call('POST', '/v1/control', { body: { cmd: 'wake' } })).status, 200);
  } finally { await own.lock(false); }
});
test('pairing closes after five wrong codes', mine, async () => {
  const secret = await own.openPairing();
  for (let i = 0; i < 5; i++) assert.equal((await call('POST', '/v1/pair', { auth: null, body: { secret: 'wrong', name: 'x' } })).json.error.code, 'wrong-code');
  assert.equal((await call('POST', '/v1/pair', { auth: null, body: { secret, name: 'x' } })).json.error.code, 'closed');
});
test('the short code can be typed instead, once', mine, async () => {
  await own.openPairing(); if (!own.typed) return;   // a program that is tested from outside does not say it
  const secret = own.typed(); assert.match(secret, /^[2-9A-HJKMNP-Z]{8}$/);
  const first = await call('POST', '/v1/pair', { auth: null, body: { secret, name: 'x' } }); assert.equal(first.status, 200);
  assert.equal((await call('GET', '/v1/state', { auth: null })).status, 401);
  assert.equal((await call('GET', `/v1/state?k=${first.json.token}`, { auth: null })).status, 401, 'a code in the address opens pictures only');
  assert.equal((await call('GET', `/v1/artwork?k=${first.json.token}`, { auth: null })).status, 200);
  assert.equal((await call('POST', '/v1/pair', { auth: null, body: { secret, name: 'x' } })).json.error.code, 'closed');
});
test('a pairing code runs out', mine, async () => {
  const secret = await own.openPairing(-1); assert.equal((await call('POST', '/v1/pair', { auth: null, body: { secret, name: 'x' } })).json.error.code, 'closed');
});
test('codes are kept as a hash only', mine, () => assert.ok(!fs.readFileSync(path.join(own.dir || dir, 'phones.json'), 'utf8').includes(token)));
test('music answers at once when it changes', mine, async () => {
  const v = (await call('GET', '/v1/music?v=-1')).json.v, waiting = call('GET', `/v1/music?v=${v}`);
  await call('POST', '/v1/media', { body: { cmd: 'next' } }); assert.notEqual((await waiting).json.v, v);
});
test('the page editor works on this computer only', mine, async () => {
  let who = '127.0.0.1'; const d = !dll && fs.mkdtempSync(path.join(os.tmpdir(), 'redeck-test-')), h = !dll && createHost({ dir: d, from: () => who });
  if (h) await new Promise(r => h.plain.listen(0, '127.0.0.1', r));
  const link = h ? h.editor(0) : await own.editor(), code = /#k=([\w-]{43})$/.exec(link)[1], base = `http://127.0.0.1:${h ? h.plain.address().port : own.port + 1}/v1`;
  const get = (p, k = code) => fetch(base + p, { headers: { Authorization: `Bearer ${k}` } }).then(r => r.status);
  try {
    assert.equal(await get('/layout'), 200); assert.equal(await get('/clients'), 200); assert.equal(await get('/layout', 'x'.repeat(43)), 401);
    assert.equal((await call('GET', '/v1/layout', { auth: code })).status, 401, 'not over the network port');
    who = '192.168.1.50'; if (!h) await own.from(who); assert.equal(await get('/layout'), 403);
  } finally { if (h) { h.plain.close(); h.plain.closeAllConnections(); fs.rmSync(d, { recursive: true }); } else await own.from('127.0.0.1'); }
});
test('only home addresses', () => {
  for (const a of ['127.0.0.1', '10.1.2.3', '172.16.0.1', '192.168.1.9', '::ffff:192.168.1.9', '169.254.1.1', '::1', 'fe80::1', 'fd12::1']) assert.ok(isHome(a), a);
  for (const a of ['8.8.8.8', '172.32.0.1', '192.169.0.1', '2a00:1450::1', '::ffff:8.8.8.8', '', undefined]) assert.ok(!isHome(a), a);
});
test('a phone can leave, and its code stops working', async () => {
  assert.equal((await call('DELETE', '/v1/pair')).status, 200); assert.equal((await call('GET', '/v1/state')).status, 401);
});
test('without encryption the network gets only the setup page', mine, async () => {
  let who = '192.168.1.50';
  const d = !dll && fs.mkdtempSync(path.join(os.tmpdir(), 'redeck-test-')), h = !dll && createHost({ dir: d, from: () => who });
  if (h) await new Promise(r => h.plain.listen(0, '127.0.0.1', r)); else await own.from(who);
  const get = p => fetch(`http://127.0.0.1:${h ? h.plain.address().port : own.port + 1}${p}`, { redirect: 'manual' }).then(r => r.status);
  try {
    for (const p of ['/v1/hello', '/v1/state', '/v1/pair', '/index.html', '/deck.js']) assert.equal(await get(p), 403, p);
    assert.equal(await get('/redeck.crt'), 200); assert.equal(await get('/redeck.mobileconfig'), 200); assert.equal(await get('/'), 302);
    who = '127.0.0.1'; if (!h) await own.from(who); assert.equal(await get('/v1/hello'), 200);
  } finally { if (h) { h.plain.close(); h.plain.closeAllConnections(); fs.rmSync(d, { recursive: true }); } }
});
