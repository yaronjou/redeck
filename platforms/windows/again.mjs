// node windows/again.mjs <page address> open|locked: the same phone comes back, after Redeck was restarted or the computer was locked.
import http from 'node:http';
import https from 'node:https';
const u = new URL(process.argv[2]), token = u.hash.slice(3), locked = process.argv[3] === 'locked'; let bad = 0;
const ca = await new Promise((done, fail) => http.get({ host: u.hostname, port: +u.port + 1, path: '/redeck.crt' }, r => { const p = []; r.on('data', c => p.push(c)); r.on('end', () => done(`-----BEGIN CERTIFICATE-----\n${Buffer.concat(p).toString('base64').match(/.{1,64}/g).join('\n')}\n-----END CERTIFICATE-----\n`)); }).on('error', fail));
const call = (m, p, b) => new Promise((done, fail) => { const d = b && JSON.stringify(b), r = https.request({ host: u.hostname, port: u.port, method: m, path: '/v1' + p, ca, timeout: 15000, headers: { Authorization: 'Bearer ' + token, ...(d && { 'Content-Length': Buffer.byteLength(d) }) } }, s => { let t = ''; s.on('data', c => { t += c; }); s.on('end', () => { let j; try { j = JSON.parse(t); } catch {} done({ s: s.statusCode, j }); }); }); r.on('error', fail); r.on('timeout', () => r.destroy(new Error('no answer'))); r.end(d); });
const is = (ok, what, more = '') => { if (!ok) bad++; console.log(`${ok ? 'ok  ' : 'FAIL'} ${what} ${more}`); };
const s = await call('GET', '/state'); is(s.s === 200, 'the phone is still known'); is(s.j?.locked === locked, `the computer says ${locked ? 'locked' : 'open'}`, `locked=${s.j?.locked}`);
if (locked) {
  is(!s.j.music && !s.j.calendar && !s.j.name && !s.j.controls, 'nothing private is shown', Object.keys(s.j).join(' '));
  for (const [m, p, b] of [['GET', '/apps'], ['GET', '/sessions'], ['POST', '/launch', { id: 'x' }], ['POST', '/control', { cmd: 'dark' }]]) is((await call(m, p, b)).s === 423, `refuses ${p}`);
  is((await call('POST', '/control', { cmd: 'wake' })).s === 200, 'but can turn the screen on');
}
process.exitCode = bad ? 1 : 0;
