// Connects the deck renderer to protocol v1. The renderer keeps its own addresses; this file translates them, hides what the
// connected computer cannot do, and keeps this phone's access code.
(function (root) {
  'use strict';
  var PD = root.PD, BASE = '/v1', KEY = 'redeck-code';

  // Which feature each widget and action key needs. '-' = works on the phone alone, missing = never on this phone version.
  var WIDGET = { clock: '-', music: 'music', volume: 'volume', controls: 'volume', brightness: 'brightness', mixer: 'mixer', calendar: 'calendar', claudecode: 'sessions', quota: 'sessions',
    usage: 'usage', inputs: 'inputs', timer: 'timer', notifications: 'notifications', mac: 'status', batteries: 'status' };
  var ACTION = { dark: 'dark', awake: 'awake', micmute: 'micmute', focus: 'focus', leftright: 'windows', fill: 'windows', playpause: 'music', prev: 'music', next: 'music', volup: 'volume', voldown: 'volume',
    audioout: 'outputs', briup: 'brightness', bridown: 'brightness', sleep: 'display', rest: '-', inputs: 'inputs', screenshot: 'screenshot' };

  var Client = root.DeckClient = { info: null, hidden: {} };

  // Inside the deck of another computer (the Mac's Windows button). Only a page of the home network may hold this one.
  Client.up = null; Client.stranger = false;
  if (root.parent && root.parent !== root) {
    var holder = ''; try { holder = root.location.ancestorOrigins ? root.location.ancestorOrigins[0] : new URL(document.referrer).origin; } catch (e) {}
    if (/^https?:\/\/(localhost|[a-z0-9-]{1,63}\.local|127\.0\.0\.1|10(\.\d{1,3}){3}|192\.168(\.\d{1,3}){2}|172\.(1[6-9]|2\d|3[01])(\.\d{1,3}){2}|169\.254(\.\d{1,3}){2})(:\d+)?$/i.test(holder)) Client.up = holder; else Client.stranger = true;
  }
  // The Mac's page keeps this PC's code for the next time, but not over a connection that others on the Wi-Fi can read or change.
  Client.safe = /^(https:|http:\/\/(localhost|127\.0\.0\.1)(:|$))/i.test(Client.up || '');
  Client.tell = function (m) { if (Client.up) root.parent.postMessage(m, Client.up); };
  PD.windowsPC = null;   // that button belongs to the Mac's own page
  if (Client.up) {
    PD.other = { name: 'Mac', icon: '<rect x="4" y="5" width="16" height="11" rx="2"/><path d="M2 19.5h20"/>', run: function () { Client.tell({ redeck: 'back' }); } };
    root.addEventListener('message', function (e) {
      if (e.source !== root.parent || e.origin !== Client.up || !e.data) return;
      if (e.data.redeck === 'insets' && e.data.insets) { var n = {}; ['t', 'r', 'b', 'l'].forEach(function (k) { n[k] = +e.data.insets[k] || 0; }); if (JSON.stringify(n) !== JSON.stringify(PD.insets)) { PD.insets = n; if (PD.refit) PD.refit(); } }
      if (e.data.redeck === 'dot') { PD.other.dot = !!e.data.on; var b = document.querySelector('.pother'); if (b) b.classList.toggle('dot', PD.other.dot); }
    });
    ['focusin', 'focusout'].forEach(function (t) { document.addEventListener(t, function (e) { if (/^(INPUT|TEXTAREA)$/.test(e.target.tagName)) Client.tell({ redeck: 'typing', on: t === 'focusin' }); }); });
    PD.onFit = function () { Client.tell({ redeck: 'shown' }); };   // the deck was drawn
    Client.tell({ redeck: 'ready' });
  }

  // The code stays in the address too: an iPhone gives a home-screen page its own empty storage, but keeps the address.
  Client.code = function (v) {
    if (v !== undefined) { try { if (v) localStorage.setItem(KEY, v); else if (localStorage.getItem(KEY) === Client.kept) localStorage.removeItem(KEY); } catch (e) {} history.replaceState(null, '', location.pathname + location.search + (v ? '#k=' + v : '')); Client.kept = v; if (!v || Client.safe) Client.tell({ redeck: 'code', code: v }); }
    if (Client.kept === undefined) { var m = /[#&]k=([\w-]{43})/.exec(location.hash); try { Client.kept = m ? m[1] : localStorage.getItem(KEY); if (m) localStorage.setItem(KEY, m[1]); } catch (e) { Client.kept = m && m[1]; } }
    return Client.kept || '';
  };

  // ---------------------------------------------------------------- one request
  function send(method, path, body, cb, timeout) {
    var r = new XMLHttpRequest();
    r.open(method, BASE + path, true);
    r.timeout = timeout || 10000;
    if (Client.code()) r.setRequestHeader('Authorization', 'Bearer ' + Client.code());
    if (body) r.setRequestHeader('Content-Type', 'application/json');
    r.onload = function () {
      var j = null; try { j = JSON.parse(r.responseText); } catch (e) {}
      if (r.status === 401 && Client.onUnpaired) Client.onUnpaired();
      cb(r.status, j);
    };
    r.onerror = r.ontimeout = function () { cb(0, null); };
    r.send(body ? JSON.stringify(body) : null);
  }
  Client.send = send;

  // ---------------------------------------------------------------- what this computer can do
  function state(feature) { return feature === '-' ? 'on' : ((Client.info || {}).features || {})[feature] ? Client.info.features[feature].state : 'none'; }
  function wants(it) { return it.t === 'app' ? 'apps' : it.t === 'w' ? WIDGET[it.w] : it.t === 'action' ? ACTION[it.a] : null; }
  PD.usable = Client.usable = function (it) { var f = wants(it); return !!f && state(f) !== 'none'; };

  /** Takes out what the computer cannot do. A page keeps its places when nothing on it was taken out; otherwise the rest closes up. */
  Client.fit = function (layout) {
    var L = JSON.parse(JSON.stringify(layout)), hidden = Client.hidden = {};
    for (var kind in L.devices) {
      var dev = L.devices[kind];
      dev.pages = (dev.pages || []).map(function (p) {
        var keep = (p.items || []).filter(Client.usable), gone = (p.items || []).filter(function (x) { return !Client.usable(x); });
        if (gone.length) { hidden[kind + '/' + p.id] = gone; keep.sort(byPlace); keep.forEach(function (x) { delete x.pos; }); }
        p.items = keep; return p;
      });
      // A page that lost its widgets and keeps only apps that are on another page too has nothing left to say.
      var bare = function (p) { return !p.items.length || (hidden[kind + '/' + p.id] || []).some(function (x) { return x.t === 'w'; }) && p.items.every(function (x) {
        return x.t === 'app' && dev.pages.some(function (o) { return o !== p && o.items.some(function (y) { return y.path === x.path; }); }); }); };
      var pages = dev.pages.filter(function (p) { return !bare(p); });
      hidden[kind] = dev.pages.map(function (p, i) { return { i: i, p: p }; }).filter(function (x) { return bare(x.p); });
      dev.pages = pages.length ? pages : dev.pages.slice(0, 1);
    }
    return L;
  };
  function byPlace(a, b) { var x = a.pos || [99, 99], y = b.pos || [99, 99]; return x[1] - y[1] || x[0] - y[0]; }
  /** The opposite, before saving: what this computer cannot do stays in the layout for one that can. */
  Client.unfit = function (layout) {
    var L = JSON.parse(JSON.stringify(layout));
    for (var kind in L.devices) {
      var dev = L.devices[kind];
      (Client.hidden[kind] || []).forEach(function (x) { if (!dev.pages.some(function (p) { return p.id === x.p.id; })) dev.pages.splice(x.i, 0, JSON.parse(JSON.stringify(x.p))); });
      dev.pages.forEach(function (p) { p.items = p.items.concat(Client.hidden[kind + '/' + p.id] || []); });
    }
    return L;
  };

  // ---------------------------------------------------------------- the renderer's addresses → protocol v1
  function same(j) { return j; }
  function num(p, k) { if (p[k] !== undefined && p[k] !== '') p[k] = Number(p[k]); else delete p[k]; return p; }
  function bare(p) { for (var k in p) if (p[k] === '') delete p[k]; return p; }
  var ROUTES = {
    'GET /info': ['GET', '/info', null, function (j) { Client.info = j; return j; }],
    'GET /stats': ['GET', '/state', null, function (j) {
      if (!j.locked) store(j.name);
      j.mac = j.name || store() || 'Computer'; j.notes = j.notifications; j.agenda = j.calendar; j.teams = j.meeting;
      if (j.agenda && j.agenda.status === 'setup') j.agenda.status = 'denied';
      return j;
    }],
    'GET /layout': ['GET', '/layout', null, function (j) {
      if (!j || !j.devices) return j;
      var L = Client.fit(j), d = PD.current, here = d && L.devices[d.kind];
      if (here && d.page > here.pages.length - 1) { d.page = here.pages.length - 1; if (PD.live) PD.live.page = d.page; }   // the page this phone was on is hidden now
      return L;
    }],
    'POST /layout': ['PUT', '/layout', function (p) { return Client.unfit(p); }, same],
    'GET /launcher': ['GET', '/apps', null, function (j) { return { selected: j.selected, all: j.all.map(function (a) { return { path: a.id, name: a.name }; }) }; }],
    'POST /launch': ['POST', '/launch', function (p) { return { id: p.path }; }, same],
    'GET /music': ['GET', '/music', null, same],
    'POST /media': ['POST', '/media', same, same],
    'GET /tools': ['GET', '/mixer', null, mixer],
    'POST /tools': ['POST', '/mixer', function (p) { delete p.feature; return num(p, 'value'); }, mixer],
    'GET /sound': ['GET', '/outputs', null, same],
    'POST /sound': ['POST', '/outputs', bare, same],
    'POST /control': ['POST', '/control', function (p) { return num(p, 'value'); }, same],
    'GET /clients': ['GET', '/clients', null, same],
    'GET /inputs': ['GET', '/inputs', null, same],
    'POST /inputs': ['POST', '/inputs', function (p) { return num(p, 'input'); }, same],
    'POST /join': ['POST', '/join', same, same],
    'POST /teams': ['POST', '/meeting', same, function (j) { j.teams = j.meeting; return j; }],
    'GET /channels': ['GET', '/channels', null, same],
    'POST /channels': ['POST', '/channels', same, function (j) { j.teams = j.meeting; return j; }],
    'GET /claudecode': ['GET', '/sessions', null, same],
    'POST /session': ['POST', '/session', function (p) { return num(num(p, 'pid'), 'pick'); }, same],
    'POST /approval/answer': ['POST', '/approval', function (p) { return { id: p.id, ok: p.ok === '1' || p.ok === 1 }; }, same],
    'GET /usage': ['GET', '/usage', null, same],
    'POST /timer': ['POST', '/timer', function (p) { return num(p, 'minutes'); }, same],
    'POST /notifications/clear': ['POST', '/notifications/clear', null, same]
  };
  function mixer(j) { return { ok: j.ok, error: j.error, state: { mixer: { apps: j.apps || [] } } }; }
  function store(v) { try { if (v) localStorage.setItem('computer', v); return localStorage.getItem('computer'); } catch (e) { return null; } }
  function pairs(s) { var o = {}; String(s || '').split('&').forEach(function (x) { var i = x.indexOf('='); if (i > 0) o[decodeURIComponent(x.slice(0, i))] = decodeURIComponent(x.slice(i + 1).replace(/\+/g, ' ')); }); return o; }

  PD.api.token = 'v1';
  PD.api.url = function (path, extra) {
    var k = Client.up ? '&k=' + Client.code() : '';   // a browser gives a framed page no cookie, so its pictures carry the code
    if (path === '/icon') return BASE + '/icon?id=' + encodeURIComponent(pairs(extra).path || '') + '&px=' + (pairs(extra).px === '440' ? 440 : 246) + k;
    if (path === '/artwork') return BASE + '/artwork?' + (extra || '') + k;
    return path + (extra ? '?' + extra : '');
  };
  PD.api.req = function (method, url, body, cb, type, timeout) {
    var i = url.indexOf('?'), path = i < 0 ? url : url.slice(0, i), query = i < 0 ? '' : url.slice(i + 1), R = ROUTES[method + ' ' + path];
    cb = cb || function () {};
    if (path === '/deck.js' || path === '/deck.css') { setTimeout(function () { cb(200, 'same'); }, 0); return; }   // start.js looks after new versions
    if (path === '/clientlog') { root.console && console.warn(decodeURIComponent(body || '')); return; }
    if (!R) { setTimeout(function () { cb(404, ''); }, 0); return; }
    var b = method === 'GET' ? null : type === 'application/json' ? JSON.parse(body) : pairs(body);
    if (b && R[2]) b = R[2](b);
    var keep = path === '/music' || path === '/sound' || path === '/stats' ? query : '';
    send(R[0], R[1] + (keep ? '?' + keep : ''), b, function (s, j) { cb(s, s === 200 && j ? JSON.stringify(R[3](j)) : j ? JSON.stringify({ ok: false, error: j.error && j.error.code }) : ''); }, timeout);
  };

  // What the computer can do may change while it runs (a permission was given, an app was updated).
  setInterval(function () {
    if (!Client.info) return;
    var was = JSON.stringify(Client.info.features);
    send('GET', '/info', null, function (s, j) { if (s !== 200) return; if (j.host.version !== Client.info.host.version && !/^(INPUT|TEXTAREA)$/.test((document.activeElement || {}).tagName)) { location.reload(); return; }   // Redeck was updated, and its page with it
      j.host.version = Client.info.host.version; Client.info = j; if (JSON.stringify(j.features) !== was && PD.current && PD.current.opts.reload) PD.current.opts.reload(); });
  }, 30000);
})(window);
