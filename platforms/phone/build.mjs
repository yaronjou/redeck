// node phone/build.mjs [--sync]: makes phone/dist, the interface every phone version carries.
// core/ is an unchanged copy of the deck renderer (MIT). --sync copies it again from OldPhoneDeck. All differences are here
// or in src/, so a newer core drops in; a patch that no longer fits stops the build.
import fs from 'node:fs';
const at = p => new URL(p, import.meta.url), read = p => fs.readFileSync(at(p), 'utf8');
if (process.argv.includes('--sync')) for (const f of ['deck.js', 'deck.css']) fs.copyFileSync(at('../../OldPhoneDeck/Sources/phonedeck/web/' + f), at('core/' + f));

let js = read('core/deck.js');
const patches = [
  ['Calendar is off', 'No calendar yet'],
  ["    var m = /k=([a-z0-9]+)/.exec(location.hash);\n    api.token = m ? m[1] : store('token');\n    if (m) store('token', api.token);\n", ''],   // client.js keeps the code
  ["mac:           { label: 'Mac Performance'", "mac:           { label: 'Performance'"],
  ["label: 'Mute Mac Mic'", "label: 'Mute Microphone'"],
  ["'Mac stays awake'", "'The computer stays awake'"],
  ["'Mac microphone muted' : 'Mac microphone on'", "'Microphone muted' : 'Microphone on'"],
  ["'The Mac stays on'], rest: ['Screen Off', 'This iPhone']", "'It stays on'], rest: ['Screen Off', 'This phone']"],
  ["'Mac asleep · tap to wake'", "'Asleep · tap to wake'"],
  ["The Mac did not switch", "The computer did not switch"],
  ["'Allow PhoneDeck in Privacy & Security → Accessibility'", "'Allow it on the computer first'"],
  ["Allow PhoneDeck in Privacy &amp; Security", "Set it up in Redeck on the computer"],
];
for (const [a, b] of patches) { if (js.split(a).length !== 2) throw new Error('The core changed, check this patch: ' + a); js = js.replace(a, b); }
js = js.replace(/\b(the|your|this|on) Mac\b/g, (_, w) => w === 'on' ? 'on the computer' : w + ' computer').replace(/\bYour Mac\b/g, 'Your computer');
js = '/* Redeck. Based on OldPhoneDeck, MIT, see LICENSE.txt. Changed by phone/build.mjs. */\n' + js.replace(/\bPhoneDeck\b/g, 'Redeck');

fs.rmSync(at('dist'), { recursive: true, force: true }); fs.mkdirSync(at('dist'));
fs.writeFileSync(at('dist/deck.js'), js);
fs.copyFileSync(at('core/deck.css'), at('dist/deck.css')); fs.copyFileSync(at('core/LICENSE'), at('dist/LICENSE.txt'));
for (const f of fs.readdirSync(at('src'))) fs.copyFileSync(at('src/' + f), at('dist/' + f));
console.log('phone/dist is ready');
