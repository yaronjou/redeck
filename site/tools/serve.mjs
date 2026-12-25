// Serves dist/ with the same headers as in production. node tools/serve.mjs [port]
import http from 'node:http'; import fs from 'node:fs'; import path from 'node:path'; import { fileURLToPath } from 'node:url';
const root = fileURLToPath(new URL('../dist/', import.meta.url)), port = Number(process.argv[2]) || 5189;
const T = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.webp': 'image/webp', '.json': 'application/json', '.wasm': 'application/wasm', '.woff2': 'font/woff2', '.woff': 'font/woff', '.bin': 'application/octet-stream', '.txt': 'text/plain' };
const rules = []; for (const l of fs.readFileSync(path.join(root, '_headers'), 'utf8').split('\n')) { if (/^\//.test(l)) rules.push([l.trim().replace('*', ''), []]); else if (l.trim()) rules.at(-1)[1].push([l.trim().split(':')[0], l.trim().slice(l.trim().indexOf(':') + 1).trim()]); }
http.createServer((q, r) => {
  let u = decodeURIComponent(q.url.split('?')[0]); if (u.endsWith('/')) u += 'index.html';
  let f = path.join(root, path.normalize(u)); if (!f.startsWith(root)) f = root + '404.html'; if (!fs.existsSync(f) && fs.existsSync(f + '.html')) f += '.html';
  const ok = fs.existsSync(f) && fs.statSync(f).isFile(); if (!ok) f = path.join(root, '404.html');
  for (const [p, h] of rules) if (u.startsWith(p)) for (const [k, v] of h) r.setHeader(k, v);
  r.writeHead(ok ? 200 : 404, { 'Content-Type': T[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(r);
}).listen(port, '127.0.0.1', () => console.log('http://127.0.0.1:' + port));
