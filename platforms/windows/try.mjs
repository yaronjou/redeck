// node windows/try.mjs "<address from the QR code>" [results folder]: pairs with a running Redeck and tries every feature once, the way a phone does.
// It changes things on that computer (volume, dark mode, windows, opens Notepad) and puts back what it can. Made for the automatic test on an empty Windows machine.
import fs from 'node:fs';
import https from 'node:https';
import path from 'node:path';

const link = new URL(process.argv[2]), out = process.argv[3] || '.', port = +link.port - 1, secret = link.hash.replace('#pair=', '');
const ca = Buffer.from(await (await fetch(`${link.origin}/redeck.crt`)).arrayBuffer()), pem = `-----BEGIN CERTIFICATE-----\n${ca.toString('base64').match(/.{1,64}/g).join('\n')}\n-----END CERTIFICATE-----\n`;
let token = '', bad = 0; const wait = ms => new Promise(r => setTimeout(r, ms));
function call(m, p, body) {
  return new Promise((done, fail) => {
    const data = body && JSON.stringify(body), r = https.request({ host: link.hostname, port, method: m, path: '/v1' + p, ca: pem, timeout: 25000, headers: { ...(token && { Authorization: `Bearer ${token}` }), ...(data && { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(data) }) } }, res => {
      const parts = []; res.on('data', c => parts.push(c)); res.on('end', () => { const b = Buffer.concat(parts); let j; try { j = JSON.parse(b); } catch {} done({ s: res.statusCode, j, b }); });
    });
    r.on('error', fail); r.on('timeout', () => r.destroy(new Error('no answer'))); r.end(data);
  });
}
async function step(name, must, work) {
  const t = Date.now(); let ok = false, say = ''; try { const r = await work(); ok = r === true || (Array.isArray(r) && r[0]); say = Array.isArray(r) ? r[1] : ''; } catch (e) { say = e.message; }
  if (!ok && must) bad++; console.log(`${ok ? 'ok  ' : must ? 'FAIL' : 'no  '} ${name.padEnd(28)} ${say ?? ''} (${Date.now() - t} ms)`);
}
const state = async () => (await call('GET', '/state')).j, press = (cmd, value) => call('POST', '/control', { cmd, ...(value !== undefined && { value }) });

await step('pairs with the code', true, async () => { const r = await call('POST', '/pair', { secret, name: 'Test', model: 'Test' }); token = r.j.token || ''; return [r.s === 200, r.j.error?.code]; });
if (!token) process.exit(1);
let info, apps = [];
await step('says what it can do', true, async () => { info = (await call('GET', '/info')).j; return [!!info.features.apps, Object.entries(info.features).map(([k, v]) => k + (v.state === 'on' ? '' : ':' + v.state)).join(' ')]; });
await step('is not seen as locked', true, async () => { const s = await state(); return [s.locked === false, `locked=${s.locked}`]; });
await step('state is quick', false, async () => { const t = Date.now(); for (let i = 0; i < 5; i++) await state(); return [Date.now() - t < 2500, `${Math.round((Date.now() - t) / 5)} ms each`]; });
await step('lists apps', true, async () => { apps = (await call('GET', '/apps')).j.all; return [apps.length > 5, `${apps.length} apps`]; });
await step('draws icons', true, async () => { let n = 0; for (const a of apps.slice(0, 15)) { const r = await call('GET', '/icon?id=' + encodeURIComponent(a.id)); if (r.s === 200 && r.b.subarray(1, 4).toString() === 'PNG') { if (!n++) fs.writeFileSync(path.join(out, 'icon.png'), r.b); } } return [n > 10, `${n} of ${Math.min(15, apps.length)}`]; });
await step('makes a first layout', true, async () => { const l = (await call('GET', '/layout')).j; return [l.devices.phone.pages.length >= 4, l.devices.phone.pages.map(p => `${p.name} ${p.items.length}`).join(', ')]; });
await step('refuses an unknown program', true, async () => (await call('POST', '/launch', { id: 'C:\\Windows\\System32\\cmd.exe' })).s === 404);
await step('opens two apps', false, async () => { const two = ['notepad', 'file explorer', 'wordpad', 'calculator', 'paint'].map(n => apps.find(a => a.name.toLowerCase() === n)).filter(Boolean).slice(0, 2); for (const a of two) { await call('POST', '/launch', { id: a.id }); await wait(3000); } return [two.length === 2, two.map(a => a.name).join(', ')]; });
await step('finds a program with only a desktop icon', true, async () => { const a = apps.find(a => a.name === 'Only On Desktop'); if (!a) return [false, 'not listed']; const i = await call('GET', '/icon?id=' + encodeURIComponent(a.id)), l = await call('POST', '/launch', { id: a.id }); await wait(2500); return [i.s === 200 && l.s === 200 && !/[\\/]/.test(a.id), `icon ${i.s}, opens ${l.s}`]; });
await step('lists, draws and opens a Steam game', true, async () => { const a = apps.find(a => a.name === 'Paper Kites'); if (!a) return [false, 'not listed']; const i = await call('GET', '/icon?id=' + encodeURIComponent(a.id)), l = await call('POST', '/launch', { id: a.id }); if (i.s === 200) fs.writeFileSync(path.join(out, 'game.png'), i.b); await wait(3000); const got = fs.existsSync(process.env.STEAM_GOT) ? fs.readFileSync(process.env.STEAM_GOT, 'utf8').trim() : ''; return [i.s === 200 && l.s === 200 && got.includes('steam://rungameid/11'), `icon ${i.s}, opens ${l.s}, Steam was told ${got}`]; });
await step('draws games with other cover names, and without a cover', true, async () => {
  const key = n => apps.find(a => a.name === n)?.id, draw = async (n, big) => (await call('GET', '/icon?id=' + encodeURIComponent(key(n) || '-') + (big ? '&px=440' : ''))).b, kites = await draw('Paper Kites'), lights = await draw('Harbour Lights'), boats = await draw('Tin Boats'), large = await draw('Paper Kites', true);
  fs.writeFileSync(path.join(out, 'boats.png'), boats); fs.writeFileSync(path.join(out, 'large.png'), large);
  return [kites.equals(lights) && boats.length > 500 && !boats.equals(kites) && large.readUInt32BE(16) === 440, `Harbour Lights is ${key('Harbour Lights')}, same picture ${kites.equals(lights)}, Tin Boats ${boats.length} bytes, large ${large.readUInt32BE(16)} px`]; });
await step('fills the front window', false, async () => { const r = await press('fill'); return [r.j.ok, r.j.error]; });
await step('puts two windows side by side', false, async () => { const r = await press('leftright'); await wait(800); return [r.j.ok, r.j.error]; });
await step('dark mode and back', true, async () => { const was = (await state()).dark; await press('dark'); const now = (await state()).dark; await press('dark'); return [was !== now && (await state()).dark === was, `${was} > ${now}`]; });
await step('keep awake and back', true, async () => { await press('awake'); const on = (await state()).controls.awake; await press('awake'); return on && !(await state()).controls.awake; });
await step('volume', false, async () => { if (info.features.volume?.state !== 'on') return [false, 'absent']; const was = (await state()).controls.volume; if (was === undefined) return [false, 'no sound device']; await press('volume', 0.3); const now = (await state()).controls.volume; await press('volume', was); return [Math.abs(now - .3) < .02, `${now}`]; });
await step('sees what a browser plays', false, async () => { const m = (await call('GET', '/music?v=-1')).j.music; return [m.title === 'Low Tide' && m.artist === 'Marble Coast', JSON.stringify(m).slice(0, 160)]; });
await step('has its cover', false, async () => { const r = await call('GET', '/artwork'); return [r.s === 200 && r.b.length > 200, `${r.b.length} bytes`]; });
await step('pauses and plays it', false, async () => { const was = (await state()).music.playing; await call('POST', '/media', { cmd: 'playpause' }); await wait(1200); const now = (await state()).music.playing; await call('POST', '/media', { cmd: 'playpause' }); return [was !== undefined && was !== now, `${was} > ${now}`]; });
await step('screen off and on', false, async () => { await press('sleepdisplay'); await wait(2500); const off = (await state()).asleep; await press('wake'); await wait(2500); const on = !(await state()).asleep; return [off && on, `off=${off} on=${on}`]; });
await step('mixer: turns one app down', false, async () => { const row = async () => (await call('GET', '/mixer')).j.apps?.find(a => /edge/i.test(a.id + a.name)); const a = await row(); if (!a) return [false, JSON.stringify((await call('GET', '/mixer')).j).slice(0, 200)]; await call('POST', '/mixer', { id: a.id, action: 'volume', value: .4 }); const now = (await row()).volume; await call('POST', '/mixer', { id: a.id, action: 'mute' }); const mute = (await row()).volume; await call('POST', '/mixer', { id: a.id, action: 'mute' }); const back = (await row()).volume, pic = (await call('GET', '/icon?id=' + encodeURIComponent(a.path))).s; return [Math.abs(now - .4) < .02 && mute === 0 && Math.abs(back - .4) < .02 && pic === 200, `${a.name} ${now} > ${mute} > ${back}, icon ${pic}`]; });
await step('changes the sound output', false, async () => { const l = (await call('GET', '/outputs')).j.outputs; if (!l || l.length < 2) return [false, `${l?.length ?? 0} outputs`]; const was = l.find(o => o.on).name, to = l.find(o => !o.on).name, r = (await call('POST', '/outputs', { device: to })).j; const ok = r.ok && r.outputs.find(o => o.on).name === to; await call('POST', '/outputs', { device: was }); return [ok, `${l.length} outputs, ${r.error || 'changed'}`]; });
await step('microphone off and on', false, async () => { const was = (await state()).controls.micMuted; if (was === undefined) return [false, 'no microphone']; await press('micmute'); const now = (await state()).controls.micMuted; await press('micmute'); return [was !== now, `${was} > ${now}`]; });
for (const p of ['mixer', 'outputs', 'sessions', 'usage', 'music?v=-1']) await step(`answers ${p.split('?')[0]}`, false, async () => { const r = await call('GET', '/' + p); return [r.s === 200, r.j?.error?.code]; });
await step('timer', true, async () => { await call('POST', '/timer', { do: 'start', minutes: 5 }); const t = (await state()).timer; await call('POST', '/timer', { do: 'stop' }); return [t.state === 'running' && t.left > 290 && (await state()).timer === null, t.state]; });
await step('layout is saved', true, async () => { const l = (await call('GET', '/layout')).j; l.accent = '#112233'; await call('PUT', '/layout', l); return (await call('GET', '/layout')).j.accent === '#112233'; });
fs.writeFileSync(path.join(out, 'page.txt'), `https://${link.hostname}:${port}/?device=phone#k=${token}`);   // for the pictures of the page; the machine is thrown away afterwards
console.log(bad ? `${bad} must-have steps failed` : 'All must-have steps work'); process.exitCode = bad ? 1 : 0;
