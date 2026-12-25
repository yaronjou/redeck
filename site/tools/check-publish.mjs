// Fails while something that only the owner can decide is open, or when private data is in the built site.
import fs from 'node:fs'; import path from 'node:path'; import { fileURLToPath } from 'node:url'; import os from 'node:os';
import cfg from '../site.config.js';
const root = fileURLToPath(new URL('../dist/', import.meta.url)), bad = [];
if (!cfg.domain) bad.push('No domain (site.config.js).'); if (cfg.repo === undefined) bad.push('site.config.js must name a repository, or null for "code comes soon".');
if (!fs.existsSync(root)) bad.push('No dist/ folder: run npm run build.');
else {
  const secret = [os.userInfo().username, os.hostname().replace(/\.local$/, ''), '/Users/'].map((s) => s.toLowerCase());
  // '.phonedeck' is where the original project keeps its code
  for (const d of ['.redeck', '.phonedeck']) try { secret.push(fs.readFileSync(path.join(os.homedir(), d, 'token'), 'utf8').trim().toLowerCase()); } catch { /* not on this Mac */ }
  const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]);
  for (const f of walk(root)) {
    if (!cfg.repo && f.endsWith('.html') && /git clone|make-app\.sh/.test(fs.readFileSync(f, 'utf8'))) bad.push(`${path.relative(root, f)} shows build commands, but there is no repository yet.`);
    const t = fs.readFileSync(f, 'latin1').toLowerCase().replaceAll('/users/me/', '').replaceAll(new URL(cfg.domain || 'http://x').host, '').replaceAll((cfg.repo || '-').toLowerCase(), ''); secret.forEach((s, i) => { if (s && t.includes(s)) bad.push(`${path.relative(root, f)} holds ${['the user name', "the Mac's name", 'a home folder path'][i] || 'an access code'}.`); }); }
}
if (!cfg.repo) console.log('Note: no repository yet, the site says that the code comes soon.');
console.log(bad.length ? 'Not ready to publish:\n- ' + bad.join('\n- ') : 'Ready to publish.'); process.exit(bad.length ? 1 : 0);
