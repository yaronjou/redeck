// node testhost/run.mjs [--as mac|windows] [--port 8190] [--lan] [--scene approval|question|meeting|timer|locked]
import os from 'node:os';
import path from 'node:path';
import readline from 'node:readline';
import { fileURLToPath } from 'node:url';
import { createHost, isHome } from './host.mjs';

const arg = (n, d) => { const i = process.argv.indexOf('--' + n); return i < 0 ? d : process.argv[i + 1]; }, has = n => process.argv.includes('--' + n);
const here = path.dirname(fileURLToPath(import.meta.url)), profile = arg('as', 'mac'), port = +arg('port', 8190), lan = has('lan');
const ip = Object.values(os.networkInterfaces()).flat().find(i => i.family === 'IPv4' && !i.internal && isHome(i.address))?.address;
const host = createHost({ profile, names: lan && ip ? [ip] : [], dir: arg('dir', path.join(here, '.state', profile)), webRoot: path.resolve(here, '../phone/dist') });
const show = () => console.log(`Add a phone: ${host.link(lan && ip ? ip : 'localhost', port)}\nOr type: ${host.typed()}\nEdit pages: ${host.editor(port)}`);

const s = host.computer.state, scenes = {
  approval: () => host.computer.ask({ project: 'demo / shop', tool: 'Bash', note: 'Run the tests', detail: 'npm test -- --run checkout' }),
  discord: () => host.computer.discord(), meeting: () => host.computer.meeting('join'), timer: () => host.computer.timer({ do: 'start', minutes: 25 }),
  locked: () => { s.locked = !s.locked; }, asleep: () => { s.asleep = !s.asleep; },
};
if (arg('scene')) scenes[arg('scene')]();
const net = lan ? '0.0.0.0' : '127.0.0.1';
host.server.listen(port, net, () => host.plain.listen(port + 1, net, () => {
  console.log(`Test host "${host.computer.name}" (${host.computer.os}) on ports ${port} and ${port + 1}${lan ? ', open to the local network' : ', this computer only'}`); show();
}));
for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => process.exit(0));
if (process.stdin.isTTY) { console.log(`Type a scene and Return: ${Object.keys(scenes).join(', ')}, pair`); }
readline.createInterface({ input: process.stdin }).on('line', l => { l = l.trim(); if (scenes[l]) scenes[l](); else if (l === 'pair') show(); });
