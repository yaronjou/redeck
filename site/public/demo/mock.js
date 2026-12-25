// The deck's Mac side, invented. Every name, song, meeting and number here is made up. Nothing leaves the page.
(function () {
  var q = new URLSearchParams(location.search), H = 3600e3, T0 = Date.now();
  q.set('device', 'phone'); q.set('dim', '99999');
  history.replaceState(null, '', location.pathname + '?' + q + '#k=demo');
  try { localStorage.setItem('page-phone', q.get('page') || '0'); } catch (e) {}
  if (q.get('inset')) document.documentElement.style.setProperty('--demo-inset', q.get('inset') + 'px');
  var fixed = q.get('clock');   // screenshots show the same time every time
  if (fixed) {
    var R = Date, p = fixed.split(':'), base = new R(2027, 2, 9, +p[0], +p[1], 12).getTime(), shift = base - R.now();
    var F = function (a, b, c, d, e, f, g) { return !(this instanceof F) ? new R(R.now() + shift).toString() : arguments.length === 0 ? new R(R.now() + shift) : arguments.length === 1 ? new R(a) : new R(a, b, c || 1, d || 0, e || 0, f || 0, g || 0); };
    F.now = function () { return R.now() + shift; }; F.parse = R.parse; F.UTC = R.UTC; F.prototype = R.prototype; window.Date = F; T0 = F.now();
  }
  var LT = Date.prototype.toLocaleTimeString; Date.prototype.toLocaleTimeString = function () { return LT.call(this, 'en-GB'); };
  function day(h, m, d) { var t = new Date(); return new Date(t.getFullYear(), t.getMonth(), t.getDate() + (d || 0), h, m || 0).getTime(); }

  // ---- drawn icons, so no real app's icon is shown
  function squircle(a, b, body) {
    return 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120"><defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop stop-color="' + a + '"/><stop offset="1" stop-color="' + b + '"/></linearGradient></defs><path d="M60 4c40 0 56 16 56 56s-16 56-56 56S4 100 4 60 20 4 60 4z" fill="url(#g)"/><g fill="none" stroke="#fff" stroke-width="7" stroke-linecap="round" stroke-linejoin="round">' + body + '</g></svg>');
  }
  var APPS = {
    Player: squircle('#2fb67c', '#0f7f5c', '<path d="M42 78V42l36-8v36"/><circle cx="34" cy="78" r="8" fill="#fff"/><circle cx="70" cy="70" r="8" fill="#fff"/>'),
    Browser: squircle('#4aa8ff', '#1d62d6', '<circle cx="60" cy="60" r="28"/><path d="M32 60h56M60 32c16 18 16 38 0 56M60 32c-16 18-16 38 0 56"/>'),
    Files: squircle('#7fb4d8', '#41729c', '<path d="M32 80V42h20l8 9h28v29z"/>'),
    Chat: squircle('#8d79f2', '#5a3fd0', '<path d="M34 38h52v34H58L44 85V72H34z"/>'),
    Editor: squircle('#3a4250', '#1a1f28', '<path d="M46 44 30 60l16 16M74 44l16 16-16 16"/>'),
    Notes: squircle('#f7c948', '#dd9a17', '<path d="M38 42h44M38 60h44M38 78h26"/>'),
    Calendar: squircle('#f2f2f4', '#cfd3da', '<g stroke="#d6483c"><path d="M34 48h52M44 32v12M76 32v12"/><path d="M34 40h52v46H34z"/></g>'),
    Mail: squircle('#58c3f0', '#2a7fd0', '<path d="M32 42h56v38H32zM32 44l28 22 28-22"/>'),
    Meet: squircle('#53c26a', '#238445', '<path d="M32 44h34v32H32zM66 56l20-11v30L66 64"/>'),
    Settings: squircle('#9aa1ab', '#5d646f', '<circle cx="60" cy="60" r="10"/><path d="M60 32v8M60 80v8M32 60h8M80 60h8M40 40l6 6M74 74l6 6M80 40l-6 6M46 74l-6 6"/>')
  };
  function app(n) { return { t: 'app', path: '/demo/' + n + '.app', name: n }; }
  function at(x, p) { x.pos = p; return x; }
  function w(n, s, p) { return { t: 'w', w: n, s: s, pos: p }; }
  function act(a, p, s) { var x = { t: 'action', a: a, pos: p }; if (s) x.s = s; return x; }
  var LAYOUT = { v: 1, gridV: 2, theme: 'night', wallpaper: 'graphite', accent: '#6D8A6C', glass: true, notifications: { enabled: false }, devices: { phone: {
    density: 'comfortable', labels: true, dock: { on: false, items: [] }, pages: [
      { id: 'a', name: 'Main', icon: 'house', items: [w('music', 'l', [0, 0]), w('volume', 'w', [0, 2]), at(app('Player'), [4, 0]), at(app('Browser'), [5, 0]), at(app('Editor'), [6, 0]), at(app('Chat'), [4, 1]), at(app('Notes'), [5, 1]), at(app('Files'), [6, 1]), w('claudecode', 'b', [4, 2])] },
      { id: 'b', name: 'AI', icon: 'sparkles', items: [w('claudecode', 'n', [0, 0]), w('usage', 'g', [3, 0])] },
      { id: 'c', name: 'Audio', icon: 'headphones', items: [w('mixer', 'g', [0, 0]), w('volume', 'v', [4, 0]), act('audioout', [5, 0], 's'), act('micmute', [5, 1], 's'), at(app('Player'), [5, 2]), at(app('Settings'), [6, 2])] },
      { id: 'd', name: 'Day', icon: 'calendar', items: [w('calendar', 'x', [0, 0]), at(app('Calendar'), [5, 0]), at(app('Mail'), [6, 0]), at(app('Meet'), [5, 1]), at(app('Chat'), [6, 1]), w('timer', 's', [5, 2])] },
      { id: 'e', name: 'Mac', icon: 'desktop', items: [act('focus', [0, 0], 's'), act('sleep', [2, 0], 's'), act('dark', [4, 0]), act('leftright', [0, 1]), act('fill', [1, 1]), act('screenshot', [2, 1]), at(app('Settings'), [3, 1]), at(app('Files'), [4, 1]), act('rest', [0, 2], 's'), act('awake', [2, 2], 's'), act('micmute', [4, 2]), w('brightness', 'v', [5, 0]), w('volume', 'v', [6, 0])] }
    ] } } };

  var art = 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="600" height="600" viewBox="0 0 600 600"><defs><linearGradient id="s" x1="0" y1="0" x2="0" y2="1"><stop stop-color="#0d3b3a"/><stop offset=".55" stop-color="#2f7d6a"/><stop offset="1" stop-color="#f0c27a"/></linearGradient></defs><rect width="600" height="600" fill="url(#s)"/><circle cx="420" cy="330" r="86" fill="#ffe3ad"/><path d="M0 420 130 300l90 78 120-140 260 230v132H0z" fill="#12403c"/><path d="M0 500q160-70 320-10t280-30v140H0z" fill="#0a2826"/><path d="M60 560h180M300 540h120" stroke="#2f7d6a" stroke-width="6" opacity=".6"/></svg>');
  var S = { vol: .56, bri: .72, playing: true, pos: 74, posAt: T0, awake: false, mic: false, dark: true, teams: null, approvals: [], timer: null, soon: false,
    mixer: [{ id: 'p', name: 'Player', volume: .8, playing: true, path: '/demo/Player.app' }, { id: 'b', name: 'Browser', volume: .35, playing: true, path: '/demo/Browser.app' }, { id: 'c', name: 'Chat', volume: .6, playing: true, path: '/demo/Chat.app' }] };
  var SONGS = [['Low Tide', 'Marble Coast', 238], ['Paper Lanterns', 'The Night Ferry', 201], ['North Window', 'Ada Vale', 254]], song = 0;
  var LONG = [
    { pid: 1, name: 'Checkout page', status: 'busy', since: T0 - 4 * 60e3, cwd: '/demo/shop', canOpen: true },
    { pid: 2, name: 'Release notes', status: 'idle', since: T0 - 2 * 60e3, cwd: '/demo/app', canOpen: true, question: { key: 'k1', ask: 'Which version number should this release get?', recap: 'The changelog is written. Eleven fixes and one new feature.', answers: [{ label: '2.4.0', line: 'A new feature', can: true }, { label: '2.3.1', line: 'Fixes only', can: true }] } },
    { pid: 3, name: 'Weather widget', status: 'idle', finished: T0 - 3 * 60e3, since: T0 - 3 * 60e3, cwd: '/demo/widgets', canOpen: true },
    { pid: 4, name: 'Garden planner', status: 'idle', since: T0 - 5 * H, cwd: '/demo/garden', canOpen: true }];
  function music() {
    var s = SONGS[song], now = Date.now(); if (S.playing) { S.pos += (now - S.posAt) / 1000; if (S.pos > s[2]) S.pos = 0; } S.posAt = now;
    return { app: 'Music', id: 'm', title: s[0], artist: s[1], album: '', playing: S.playing, hasArt: true, duration: s[2], position: S.pos };
  }
  function bars(n, f) { var b = []; for (var i = 0; i < n; i++) b.push(Math.max(0, Math.round(f(i) * 100) / 100)); return b; }
  function part(b, k) { var usd = b.reduce(function (x, y) { return x + y; }, 0), t = usd * 9e5; return { usd: usd, tokens: t, cached: t * .91, written: t * .01, answers: 40 * k, unknown: 0, bars: b, models: [{ model: 'claude-opus-5-6', usd: usd * .7, tokens: t * .6 }, { model: 'claude-sonnet-5-6', usd: usd * .22, tokens: t * .3 }, { model: 'claude-haiku-5-5', usd: usd * .08, tokens: t * .1 }] }; }
  var hour = new Date().getHours();
  function events() {
    var e = [{ title: 'Morning walk', start: day(8), end: day(8, 40), color: '#6D8A6C' }, { title: 'Design review', start: day(11), end: day(11, 45), color: '#3e8ed0', location: 'Room 2', join: 'Meet' }, { title: 'Lunch with Noa', start: day(13), end: day(14), color: '#e0a030', location: 'Garden cafe' }, { title: 'Pottery class', start: day(18, 30), end: day(20), color: '#c0607a' }, { title: 'Team stand-up', start: day(9, 30, 1), end: day(9, 45, 1), color: '#3e8ed0' }, { title: 'Dentist', start: day(16, 0, 1), end: day(16, 30, 1), color: '#8d79f2' }];
    if (S.soon) e.unshift({ key: 's1', title: 'Quarter planning', start: S.soon, end: S.soon + 30 * 60e3, color: '#3e8ed0', join: 'Meet' });
    return e.map(function (x, i) { x.allDay = false; x.location = x.location || ''; x.key = x.key || 'e' + i; return x; });
  }
  function stats() {
    return { mac: 'Demo Mac', layout: 1, dark: S.dark, now: Date.now(), zone: -new Date().getTimezoneOffset(), locked: false, timer: S.timer && { state: S.timer.run ? 'running' : 'paused', left: S.timer.run ? Math.max(0, (S.timer.end - Date.now()) / 1000) : S.timer.left, total: S.timer.total, end: S.timer.end, clock: true }, teams: S.teams, approvals: S.approvals,
      batteries: [{ name: 'Mac', kind: 'mac', level: 82, charging: true }, { name: 'Headphones', kind: 'headphones', level: 64, charging: false }, { name: 'Keyboard', kind: 'keyboard', level: 47, charging: false }],
      music: music(), notes: { access: 'ok', seq: 0, badges: { '/demo/Chat.app': '2' }, items: [] }, net: { rx: 1, tx: .1, history: [] },
      controls: { volume: S.vol, brightness: S.bri, dark: S.dark, awake: S.awake, micMuted: S.mic, perf: { cpu: 18, mem: 52, disk: 41 } }, agenda: { status: 'ok', events: events() } };
  }
  function answer(method, path, args) {
    var ok = { ok: true };
    switch (path) {
      case '/info': return { width: 960, height: 640 };
      case '/launcher': return { selected: null, all: Object.keys(APPS).map(function (n) { return { name: n, path: '/demo/' + n + '.app' }; }) };
      case '/layout': return LAYOUT;
      case '/stats': return stats();
      case '/music': return { v: 1, music: music() };
      case '/claudecode': return { sessions: LONG, usage: { limits: [{ group: 'weekly', percent: 38, resets: new Date(T0 + 3 * 24 * H).toISOString() }] } };
      case '/usage': return { ready: true, at: Date.now(), day: part(bars(24, function (i) { return i < 8 || i > hour ? 0 : 1.2 + 1.1 * Math.sin(i * 1.7); }), 1), week: part(bars(7, function (i) { return 9 + 6 * Math.sin(i * 2.1); }), 7), month: part(bars(30, function (i) { return 8 + 6 * Math.sin(i * 1.3); }), 30), days: bars(30, function (i) { return day(0, 0, i - 29); }) };
      case '/tools':
        if (method === 'POST') { var a = S.mixer.filter(function (x) { return x.id === args.id; })[0]; if (a) { if (args.action === 'mute') { var v = a.volume; a.volume = v < .005 ? a.was || .5 : 0; a.was = v; } else a.volume = +args.value; } }
        return { ok: true, state: { mixer: { apps: S.mixer }, keepAwake: { on: S.awake } } };
      case '/sound': return { ok: true, devices: [{ name: 'Mac Speakers', on: true, detail: '', sections: [] }, { name: 'Headphones', on: false, detail: '64%', sections: [] }, { name: 'Living Room', on: false, detail: '', sections: [] }] };
      case '/media': if (/next|prev/.test(args.cmd || args['do'] || JSON.stringify(args))) { song = (song + 1) % SONGS.length; S.pos = 0; } else S.playing = !S.playing; return ok;
      case '/control': var c = args.cmd || args.c || args.a || '', val = args.value !== undefined ? +args.value : args.v !== undefined ? +args.v : NaN;
        if (/volume/.test(JSON.stringify(args)) && !isNaN(val)) S.vol = val; else if (/brightness/.test(JSON.stringify(args)) && !isNaN(val)) S.bri = val; else if (/awake/.test(JSON.stringify(args))) S.awake = !S.awake; else if (/mic/.test(JSON.stringify(args))) S.mic = !S.mic;
        return ok;
      case '/teams': var k = args.press; if (k === 'leave') S.teams = null; else if (S.teams) S.teams[k] = !S.teams[k]; return { ok: true, teams: S.teams };
      case '/timer': var d = args['do'], m = +args.min || 25;
        if (d === 'start') S.timer = { run: true, total: m * 60, end: Date.now() + m * 60e3 }; else if (d === 'pause' && S.timer) { S.timer.left = (S.timer.end - Date.now()) / 1000; S.timer.run = false; } else if (d === 'resume' && S.timer) { S.timer.end = Date.now() + S.timer.left * 1000; S.timer.run = true; } else S.timer = null;
        return ok;
      case '/session': LONG.forEach(function (x) { if (x.pid === +args.pid) { x.finished = 0; if (args['do'] !== 'open') { x.question = null; if (args['do'] === 'answer') x.status = 'busy'; } } }); return ok;
      case '/approval/answer': S.approvals = []; return ok;
      default: return method === 'POST' ? ok : [];
    }
  }
  window.XMLHttpRequest = function () {
    var x = this; x.headers = {};
    x.open = function (m, u) { x.m = m; x.u = u; }; x.setRequestHeader = function () {}; x.abort = function () {};
    x.send = function (b) {
      var path = x.u.split('?')[0], args = {};
      String(b || '').split('&').forEach(function (p) { var i = p.indexOf('='); if (i > 0) args[p.slice(0, i)] = decodeURIComponent(p.slice(i + 1)); });
      if (/deck\.(js|css)$/.test(path)) { setTimeout(function () { x.status = 200; x.responseText = 'demo'; x.onload && x.onload(); }, 5); return; }
      var wait = path === '/music' ? 1500 : 30;
      setTimeout(function () { x.status = 200; x.responseText = JSON.stringify(answer(x.m, path, args)); x.onload && x.onload(); }, wait);
    };
  };

  // ---- the page around the demo can ask for a scene
  var NAMES = { main: 0, claude: 1, sound: 2, day: 3, mac: 4 };
  function closeAll() { S.teams = null; S.approvals = []; S.timer = null; S.soon = false; var d = PD.current; if (d.restMode) d.rest(null); if (d.qsEl) { d.qsEl.remove(); d.qsEl = null; } }
  window.DEMO = { icon: function (p) { return APPS[(/([^/]+)\.app/.exec(p) || [])[1]] || APPS.Files; }, art: art,
    scene: function (n) {
      var d = PD.current; closeAll();
      if (n === 'meeting') S.teams = { since: Date.now() - 7 * 60e3 - 24e3, mic: false, camera: true, hand: false, share: false };
      else if (n === 'approval') S.approvals = [{ id: 'a' + Date.now(), project: 'shop', tool: 'Bash', note: 'Run the tests', detail: 'npm test -- --run checkout' }];
      else if (n === 'question') { LONG[1].status = 'idle'; LONG[1].question = LONG[1].question || { key: 'k1', ask: 'Which version number should this release get?', recap: 'The changelog is written.', answers: [{ label: '2.4.0', line: 'A new feature', can: true }, { label: '2.3.1', line: 'Fixes only', can: true }] }; d.goTo(1); setTimeout(function () { d.question(LONG[1]); }, 350); }
      else if (n === 'timer') { S.timer = { run: true, total: 1500, end: Date.now() + 1124e3 }; }
      else if (n === 'rest') { d.rest('clock'); }
      else if (n in NAMES) d.goTo(NAMES[n]);
      if (PD.refresh) PD.refresh();
    },
    ready: function () {
      addEventListener('message', function (e) { if (e.source === parent && e.data && e.data.scene) DEMO.scene(e.data.scene); });
      if (q.get('scene')) setTimeout(function () { DEMO.scene(q.get('scene')); }, 900);
      if (parent !== window) setTimeout(function () { parent.postMessage({ deck: 'ready' }, '*'); }, 300);
    } };
})();
