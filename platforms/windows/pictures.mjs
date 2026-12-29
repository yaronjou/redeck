// node windows/pictures.mjs <browser> <page address> <folder>: pictures of the five pages, in a Chromium browser the size of a phone. Never longer than a minute.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const [browser, address, out] = process.argv.slice(2), profile = fs.mkdtempSync(path.join(os.tmpdir(), 'redeck-pictures-')), port = 9300 + Math.floor(Math.random() * 500), wait = ms => new Promise(r => setTimeout(r, ms));
const p = spawn(browser, ['--headless=new', '--ignore-certificate-errors', '--no-first-run', '--disable-gpu', `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`, 'about:blank'], { stdio: 'ignore' });
const end = code => { p.kill('SIGKILL'); process.exit(code); }; setTimeout(() => { console.log('Pictures took too long'); end(1); }, 60000);
let tab; for (let i = 0; !tab && i < 60; i++) { await wait(250); tab = await fetch(`http://127.0.0.1:${port}/json`).then(r => r.json()).then(l => l.find(t => t.type === 'page')).catch(() => null); }
const ws = new WebSocket(tab.webSocketDebuggerUrl); await new Promise(r => { ws.onopen = r; });
let n = 0; const waiting = {}; ws.onmessage = m => { const j = JSON.parse(m.data); if (j.method === 'Runtime.exceptionThrown') console.log('Page error:', j.params.exceptionDetails.exception?.description?.split('\n')[0]); waiting[j.id]?.(j.result); };
const send = (method, params = {}) => new Promise(r => { waiting[++n] = r; ws.send(JSON.stringify({ id: n, method, params })); });
await send('Runtime.enable'); await send('Page.enable'); await send('Emulation.setDeviceMetricsOverride', { width: 844, height: 390, deviceScaleFactor: 1, mobile: true }); await send('Emulation.setTouchEmulationEnabled', { enabled: true });
for (let i = 0; i < 5; i++) {
  await send('Page.navigate', { url: 'about:blank' }); await send('Page.navigate', { url: address.replace('?device', `?page=${i}&device`) }); await wait(3500);
  fs.writeFileSync(path.join(out, `page-${i}.jpg`), Buffer.from((await send('Page.captureScreenshot', { format: 'jpeg', quality: 72 })).data, 'base64'));
}
console.log('Pictures are ready'); end(0);
