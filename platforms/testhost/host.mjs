// The reference host: protocol v1 over TLS with invented data (data.mjs). It controls nothing.
// The conformance tests run against it, and against every real host.
import { createHash, randomBytes, randomInt, timingSafeEqual } from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import path from 'node:path';
import { certificate, profile as iosProfile } from './cert.mjs';
import { computer, ART } from './data.mjs';

const V1 = JSON.parse(fs.readFileSync(new URL('../protocol/v1.json', import.meta.url), 'utf8'));
const LETTERS = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';   // for the code a person types: nothing that looks like something else
const sha = s => createHash('sha256').update(s).digest();
const same = (a, b) => a.length === b.length && timingSafeEqual(a, b);

/** Private IPv4, loopback, link-local and private IPv6 only. Anything else is dropped before a byte is read. */
export function isHome(address = '') {
  const a = address.replace(/^::ffff:/, ''), b = a.split('.').map(Number);
  if (b.length === 4) return b[0] === 127 || b[0] === 10 || (b[0] === 172 && b[1] >= 16 && b[1] <= 31) || (b[0] === 192 && b[1] === 168) || (b[0] === 169 && b[1] === 254);
  return a === '::1' || /^fe[89ab][0-9a-f]:/i.test(a) || /^f[cd][0-9a-f]{2}:/i.test(a);
}

const kinds = { string: v => typeof v === 'string' && v.length < 4096, number: v => typeof v === 'number' && Number.isFinite(v), boolean: v => typeof v === 'boolean', object: v => v !== null && typeof v === 'object' && !Array.isArray(v) };
function wrong(rules = {}, given) {
  for (const [name, rule] of Object.entries(rules)) {
    const optional = typeof rule === 'string' && rule.endsWith('?'), v = given[name];
    if (v === undefined) { if (optional) continue; return name; }
    if (Array.isArray(rule) ? !rule.includes(v) : !kinds[rule.replace('?', '')](v)) return name;
  }
  return null;
}

/** A page elsewhere could point its own name at this computer; only the computer's own kinds of names are answered. */
function ownName(host = '') { const h = host.replace(/:\d+$/, ''); return h === 'localhost' || /^[a-z0-9-]{1,63}\.local$/i.test(h) || (/^[\d.]+$/.test(h) && isHome(h)); }

const PAGES = { '/': 'index.html', '/index.html': 0, '/setup': 'setup.html', '/setup.js': 0, '/studio': 'studio.html', '/deck.js': 0, '/deck.css': 0, '/phone.css': 0, '/glyphs.js': 0, '/client.js': 0, '/start.js': 0, '/manifest.json': 0, '/icon.svg': 0, '/icon.png': 0 };
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.json': 'application/manifest+json' };

export function createHost({ profile = 'mac', dir, webRoot, names = [], from = req => req.socket.remoteAddress } = {}) {
  const pc = computer(profile), tls = certificate(dir, names), file = path.join(dir, 'phones.json');
  const saved = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : { id: randomBytes(8).toString('hex'), phones: [] };
  const keep = () => fs.writeFileSync(file, JSON.stringify(saved, null, 1), { mode: 0o600 });
  keep();
  let pairing = null; const editor = randomBytes(32).toString('base64url'), clients = {};   // editor: the code of the page editor on this computer itself

  function openPairing(seconds = V1.limits.pairSeconds) {
    pairing = { secret: randomBytes(16).toString('base64url'), typed: Array.from({ length: 8 }, () => LETTERS[randomInt(LETTERS.length)]).join(''), until: Date.now() + seconds * 1000, tries: 0 };
    return pairing.secret;
  }
  const pairingOpen = () => !!pairing && Date.now() < pairing.until;
  function phoneFor(req) {
    // Pictures in a page can't carry the header, so for them alone the cookie counts, or the code in the address.
    const t = /^Bearer ([\w-]{43})$/.exec(req.headers.authorization || '') || (/^GET \/v1\/(icon|artwork)(\?|$)/.test(`${req.method} ${req.url}`) && (/(?:^|; )redeck=([\w-]{43})(?:;|$)/.exec(req.headers.cookie || '') || /[?&]k=([\w-]{43})(?:&|$)/.exec(req.url))); if (!t) return null;
    if (!req.socket.encrypted && /^(::ffff:)?127\.|^::1$/.test(from(req)) && same(sha(t[1]), sha(editor))) return { id: 'editor' };
    const h = sha(t[1]); return saved.phones.find(p => same(Buffer.from(p.hash, 'hex'), h)) || null;
  }

  function reply(res, status, body, type = 'application/json') {
    const data = type === 'application/json' ? Buffer.from(JSON.stringify(body)) : Buffer.from(body);
    res.writeHead(status, { 'Content-Type': type, 'Content-Length': data.length, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' }); res.end(data);
  }
  const fail = (res, status, code, message) => reply(res, status, { error: { code, message } });

  async function body(req) {
    const parts = []; let size = 0;
    for await (const c of req) { size += c.length; if (size > V1.limits.bodyBytes) return { tooLarge: true }; parts.push(c); }
    if (!size) return { value: {} };
    try { const value = JSON.parse(Buffer.concat(parts)); return kinds.object(value) ? { value } : { bad: true }; } catch { return { bad: true }; }
  }

  async function handle(req, res) {
    const url = new URL(req.url, 'https://deck'), route = V1.routes.find(r => r.p === url.pathname && r.m === req.method);
    if (!ownName(req.headers.host)) return fail(res, 403, 'name', 'Unknown name');
    if (req.headers.origin && req.headers.origin !== `${req.socket.encrypted ? 'https' : 'http'}://${req.headers.host}`) return fail(res, 403, 'browser', 'Other pages cannot use this service');
    if (!route) return V1.routes.some(r => r.p === url.pathname) ? fail(res, 405, 'method', 'Wrong method') : fail(res, 404, 'not-found', 'No such address');
    const phone = phoneFor(req);
    if (!route.open && !phone) return fail(res, 401, 'unpaired', 'Pair this phone first');
    const read = route.m === 'POST' || route.m === 'PUT' ? await body(req) : { value: {} };
    if (read.tooLarge) return fail(res, 413, 'too-large', 'The request is too large');
    const b = read.value, bad = read.bad ? 'body' : wrong(route.body, b);
    if (bad) return fail(res, 400, 'bad-request', `Check "${bad}"`);
    const q = Object.fromEntries(url.searchParams); for (const [k, rule] of Object.entries(route.query || {})) if (String(rule).startsWith('number') && q[k] !== undefined) q[k] = Number(q[k]);
    if (wrong(route.query, q)) return fail(res, 400, 'bad-request', `Check "${wrong(route.query, q)}"`);
    if (route.p === '/v1/hello') return reply(res, 200, { protocol: { min: 1, max: V1.version }, id: saved.id, pairing: pairingOpen() });
    if (route.p === '/v1/pair' && route.m === 'POST') return pair(req, res, b);
    const allowed = route.whenLocked === true || (Array.isArray(route.whenLocked) && route.whenLocked.includes(b.cmd));
    if (pc.state.locked && !allowed) return fail(res, 423, 'locked', 'The computer is locked');
    const feature = route.feature === 'by-command' ? V1.commands[b.cmd] : route.feature;
    if (feature && pc.features[feature]?.state !== 'on') return fail(res, 404, 'no-feature', `This computer has no "${feature}"`);
    act(route, b, q, phone, req, res);
  }

  function pair(req, res, b) {
    if (!pairingOpen()) { pairing = null; return fail(res, 403, 'closed', 'Choose Add Phone on the computer'); }
    if (!same(sha(b.secret), sha(pairing.secret)) && !same(sha(b.secret), sha(pairing.typed))) { if (++pairing.tries >= V1.limits.pairAttempts) pairing = null; return fail(res, 403, 'wrong-code', 'The code does not match'); }
    pairing = null;   // a code works once
    const token = randomBytes(32).toString('base64url'), phone = { id: randomBytes(8).toString('hex'), name: b.name.slice(0, 60), model: (b.model || '').slice(0, 60), hash: sha(token).toString('hex'), since: Date.now() };
    saved.phones.push(phone); keep();
    console.log(`Paired: ${phone.name}`);
    res.setHeader('Set-Cookie', `redeck=${token}; Path=/v1/; HttpOnly; SameSite=Strict; Max-Age=34560000${req.socket.encrypted ? '; Secure' : ''}`);
    reply(res, 200, { token, phone: phone.id, host: { id: saved.id, name: pc.name, os: pc.os } });
  }

  function act(route, b, q, phone, req, res) {
    const ok = r => r ? reply(res, 200, r) : fail(res, 404, 'gone', 'It is not there any more');
    switch (`${route.m} ${route.p.slice(3)}`) {
      case 'DELETE /pair': saved.phones = saved.phones.filter(p => p !== phone); keep(); return ok({ ok: true });
      case 'GET /info': {   // a home-screen page may start without the cookie: give it again
        const t = /^Bearer (.+)$/.exec(req.headers.authorization)[1]; res.setHeader('Set-Cookie', `redeck=${t}; Path=/v1/; HttpOnly; SameSite=Strict; Max-Age=34560000${req.socket.encrypted ? '; Secure' : ''}`);
      } return ok({ protocol: { min: 1, max: V1.version }, host: { id: saved.id, name: pc.name, os: pc.os, version: 'test' }, features: pc.features });
      case 'GET /clients': return ok(clients);
      case 'GET /state': { if (['phone', 'tablet'].includes(q.dev)) clients[q.dev] = { at: Date.now(), page: q.page || 0, w: q.w || 0, h: q.h || 0 }; const s = pc.snapshot(); return ok(s.locked ? Object.fromEntries(V1.lockedState.map(k => [k, s[k]])) : s); }
      case 'GET /layout': return ok(pc.layout());
      case 'PUT /layout': return ok(pc.saveLayout(b));
      case 'GET /apps': return ok(pc.apps());
      case 'GET /icon': { const i = pc.icon(q.id); return i ? reply(res, 200, i, 'image/svg+xml') : ok(null); }
      case 'POST /launch': return ok(pc.launch(b.id));
      case 'GET /music': return pc.music(q.v, r => reply(res, 200, r));
      case 'GET /artwork': return reply(res, 200, ART, 'image/svg+xml');
      case 'POST /media': return ok(pc.media(b.cmd));
      case 'GET /mixer': return ok(pc.mixer());
      case 'POST /mixer': return ok(pc.setMixer(b));
      case 'GET /outputs': return ok(pc.outputs());
      case 'POST /outputs': return ok(pc.setOutput(b));
      case 'POST /control': { const r = pc.control(b.cmd, b.value); return r ? ok(r) : fail(res, 400, 'bad-request', 'Check "value"'); }
      case 'POST /join': return ok(pc.join(b.key));
      case 'POST /meeting': return ok(pc.meeting(b.press));
      case 'GET /channels': return ok(pc.channels());
      case 'POST /channels': return ok(pc.move(b.id));
      case 'GET /inputs': return ok(pc.inputs());
      case 'POST /inputs': return ok(pc.setInput(b));
      case 'GET /sessions': return ok(pc.sessions());
      case 'POST /session': return ok(pc.session(b));
      case 'POST /approval': return ok(pc.approve(b.id, b.ok));
      case 'GET /usage': return ok(pc.usage());
      case 'POST /timer': return ok(pc.timer(b));
      case 'POST /notifications/clear': return ok(pc.clearNotifications());
    }
  }

  /** The page's own files. They hold no data, so they need no code. */
  function page(req, res) {
    const p = new URL(req.url, 'https://deck').pathname;
    if (req.method !== 'GET' || !(p in PAGES) || !webRoot) return false;
    const f = path.join(webRoot, PAGES[p] || p.slice(1)); if (!fs.existsSync(f)) return false;
    reply(res, 200, fs.readFileSync(f), TYPES[path.extname(f)]); return true;
  }
  const guard = (req, res) => page(req, res) || handle(req, res).catch(e => { console.error(e); if (!res.headersSent) fail(res, 500, 'error', 'Something went wrong'); });
  const server = https.createServer({ key: tls.key, cert: tls.cert, minVersion: 'TLSv1.2' }, guard);

  // Without encryption: to the network only the setup page and the certificate. The deck itself answers here only on this computer.
  const plain = http.createServer((req, res) => {
    const p = new URL(req.url, 'http://deck').pathname, local = /^(::ffff:)?127\.|^::1$/.test(from(req));
    if (!ownName(req.headers.host)) return fail(res, 403, 'name', 'Unknown name');
    if (p === '/redeck.mobileconfig') return reply(res, 200, iosProfile(tls.caDER), 'application/x-apple-aspen-config');
    if (p === '/redeck.crt') return reply(res, 200, tls.caDER, 'application/x-x509-ca-cert');
    if (p === '/setup' || p === '/setup.js' || p === '/phone.css' || local) return guard(req, res);
    if (p === '/') { res.writeHead(302, { Location: '/setup' }); return res.end(); }
    fail(res, 403, 'encrypted-only', 'Use the encrypted address');
  });
  for (const s of [server, plain]) s.on('connection', c => { if (!isHome(c.remoteAddress)) c.destroy(); });

  return {
    editor: port => `http://localhost:${port + 1}/studio#k=${editor}`,
    computer: pc, server, plain, ca: tls.ca, id: saved.id, openPairing, typed: () => pairing?.typed,
    /** What the code on the computer's screen holds. The secret is after #, so it is not sent until the connection is encrypted. */
    link: (host, port) => `http://${host}:${port + 1}/setup#pair=${openPairing()}`,
  };
}
