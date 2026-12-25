// node phone/build.mjs [--sync]: makes phone/dist, the interface every phone version carries.
// core/ is an unchanged copy of the deck renderer (MIT). --sync copies it again from deck/, the Mac's version. All differences are here
// or in src/, so a newer core drops in; a patch that no longer fits stops the build.
import fs from 'node:fs';
const at = p => new URL(p, import.meta.url), read = p => fs.readFileSync(at(p), 'utf8');
if (process.argv.includes('--sync')) for (const f of ['deck.js', 'deck.css']) fs.copyFileSync(at('../../deck/Sources/redeck/web/' + f), at('core/' + f));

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
  ["</g>') + '</span>Mac locked'", "</g>') + '</span>Locked'"],
  ["The Mac did not switch", "The computer did not switch"],
  ["'Allow Redeck in Privacy & Security → Accessibility'", "'Allow it on the computer first'"],
  ["Allow Redeck in Privacy &amp; Security", "Set it up in Redeck on the computer"],
];
for (const [a, b] of patches) { if (js.split(a).length !== 2) throw new Error('The core changed, check this patch: ' + a); js = js.replace(a, b); }
js = js.replace(/\b(the|your|this|on) Mac\b/g, (_, w) => w === 'on' ? 'on the computer' : w + ' computer').replace(/\bYour Mac\b/g, 'Your computer');
js = '/* Redeck. Based on OldPhoneDeck, MIT, see LICENSE.txt. Changed by phone/build.mjs. */\n' + js.replace(/\bPhoneDeck\b/g, 'Redeck');

// The Mac's page editor (Command Center) for this computer: without what only the Mac has.
let ed = fs.readFileSync(at('../../deck/Sources/redeck/web/studio.html'), 'utf8').replace(/\r\n/g, '\n');   // git on Windows may change the line ends
const usable = t => `if (!DeckClient.usable(${t})) return; `;
for (const [a, b] of [
  ['<script src="/symbols.js"></script>\n<script src="/deck.js"></script>', '<script src="/glyphs.js"></script>\n<script src="/deck.js"></script>\n<script src="/client.js"></script>'],
  ["api.token = (/k=([a-z0-9]+)/.exec(location.hash) || [])[1] || localStorage.getItem('token');\nif (api.token) localStorage.setItem('token', api.token);\n",
    "const closed = () => { document.body.innerHTML = '<p style=\"padding:60px;text-align:center;color:#999\">Right-click the Redeck icon next to the clock and choose Edit Pages.</p>'; };\nDeckClient.onUnpaired = closed;\n"],
  ["if (!info.port) { document.body.innerHTML = '<p style=\"padding:60px;text-align:center;color:#999\">Open the Command Center from the Redeck menu bar icon.</p>'; return; }", 'if (!info.host) { closed(); return; }'],
  ["localStorage.getItem('cc-kind') || 'classic'", "localStorage.getItem('cc-kind') || 'phone'"],
  ["['classic', 'phone', 'tablet'].map(k =>", "['phone', 'tablet'].map(k =>"],
  ["phone: 'iPhone 17', tablet: 'iPad mini'", "phone: 'iPhone', tablet: 'iPad'"],
  ["    if (!q || 'claude talk'.includes(q)) {", '    if (false) {'],   // talking to Claude runs on the Mac
  ['<title>Redeck Command Center</title>', '<title>Redeck: Edit Pages</title>'],
  ["Object.entries(PD.WIDGETS).forEach(([k, w]) => {\n", "Object.entries(PD.WIDGETS).forEach(([k, w]) => {\n      " + usable("{ t: 'w', w: k }") + '\n'],
  ["      if (a.old) return;\n", "      if (a.old) return; " + usable("{ t: 'action', a: k }") + '\n'],
  ['<span class="ltab" data-tab="projects">Claude Code</span>', ''],
  ['Re<b>deck</b> <span style="color:var(--muted);font-weight:500">Command Center</span>', 'Redeck <span style="color:var(--muted);font-weight:500">Edit Pages</span>'],
  ['</head>', '<style>#shortcut, .nav[data-pane="notes"], .nav[data-pane="connect"] { display: none !important; }</style>\n</head>'],
]) {
  if (ed.split(a).length !== 2) throw new Error('The page editor changed, check this patch: ' + a); ed = ed.replace(a, () => b);
}
ed = ed.replace(/⌘Z/g, 'Ctrl+Z').replace(/\b(the|your|this) Mac\b/g, '$1 computer').replace(/live Mac data/g, 'live data').replace('all three decks', 'every connected device').replace(/(iPhone) 17/g, '$1');

fs.rmSync(at('dist'), { recursive: true, force: true }); fs.mkdirSync(at('dist'));
fs.writeFileSync(at('dist/deck.js'), js);
fs.writeFileSync(at('dist/studio.html'), ed);
fs.copyFileSync(at('core/deck.css'), at('dist/deck.css')); fs.copyFileSync(at('core/LICENSE'), at('dist/LICENSE.txt'));
for (const f of fs.readdirSync(at('src'))) fs.copyFileSync(at('src/' + f), at('dist/' + f));
console.log('phone/dist is ready');
