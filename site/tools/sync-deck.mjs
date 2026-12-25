// Copies the deck's own page into the site as a demo. deck.js and deck.css stay as they are, except that the notch
// inset can be set from outside (a browser frame has no safe area).
import fs from 'node:fs';
const from = new URL('../../release/deck/Sources/redeck/web/', import.meta.url), alt = new URL('../../deck/Sources/redeck/web/', import.meta.url);
const src = fs.existsSync(from) ? from : alt, to = new URL('../public/demo/', import.meta.url);
fs.mkdirSync(to, { recursive: true });
let js = fs.readFileSync(new URL('deck.js', src), 'utf8');
const a = "padding:env(safe-area-inset-top) env(safe-area-inset-right) env(safe-area-inset-bottom) env(safe-area-inset-left)";
if (!js.includes(a)) throw new Error('deck.js changed: the safe-area line was not found');
js = js.replace(a, 'padding:0 var(--demo-inset,0px)');
fs.writeFileSync(new URL('deck.js', to), js);
fs.copyFileSync(new URL('deck.css', src), new URL('deck.css', to));
fs.copyFileSync(new URL('../../../LICENSE', src), new URL('LICENSE.txt', to));
console.log('demo updated from', src.pathname);
