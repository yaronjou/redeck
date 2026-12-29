/* Redeck deck renderer, shared by every device and by the Mac's Command Center preview.
   MUST stay ES5 (the iPhone 4S runs iOS 9 Safari): no let/const, arrows, template strings,
   for-of, Array#find/includes, Element#closest or NodeList#forEach.

   Layout model (stored on the Mac, edited in the Command Center):
     layout.devices[kind] = { density, labels, dock: { on, items }, grid, pages: [{ id, name, icon, shortcut, grid, items }] }
     item = { t: 'app', path, name } | { t: 'claude' } | { t: 'action', a } | { t: 'w', w: widget, s: 's'|'m'|'l' }
   Pages are grids of cells (one cell = one app key). Widgets come in four sizes:
     Small 2×1 (a glanceable strip), Bar 4×1 (a full-width strip), Medium 2×2 (a square), Large 4×2 (the full widget).
   Items flow into the grid in order, each taking the first free spot that fits. */
(function (root) {
  'use strict';
  var PD = root.PD = {};

  // ---------------------------------------------------------------- helpers
  function el(tag, cls, html) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (html !== undefined) e.innerHTML = html;
    return e;
  }
  function q(node, sel) { return node.querySelector(sel); }
  function esc(s) { return String(s === undefined || s === null ? '' : s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  function each(list, fn) { for (var i = 0; i < list.length; i++) fn(list[i], i); }
  function find(list, fn) { for (var i = 0; i < list.length; i++) if (fn(list[i], i)) return list[i]; return null; }
  function closest(node, attr, stop) {
    while (node && node !== stop && node.nodeType === 1) { if (node.getAttribute(attr) !== null) return node; node = node.parentNode; }
    return null;
  }
  function px(e, props) { for (var k in props) e.style[k] = Math.round(props[k]) + 'px'; }
  function store(k, v) { try { if (v === undefined) return localStorage.getItem(k); localStorage.setItem(k, v); } catch (e) { return null; } }
  function uid() { return Math.random().toString(36).slice(2, 9); }
  function clone(o) { return JSON.parse(JSON.stringify(o)); }
  function fmt(n) { return n >= 100 ? Math.round(n) : n >= 10 ? n.toFixed(0) : n.toFixed(1); }
  function mmss(s) { s = Math.max(0, Math.floor(s)); return Math.floor(s / 60) + ':' + ('0' + s % 60).slice(-2); }
  function ago(ms) {
    var s = Math.round((Date.now() - ms) / 1000);
    return s < 60 ? 'now' : s < 3600 ? Math.round(s / 60) + 'm' : s < 86400 ? Math.round(s / 3600) + 'h' : Math.round(s / 86400) + 'd';
  }
  var SVG_ATTR = ' viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg"';
  function icon(path) { return '<svg' + SVG_ATTR + '>' + path + '</svg>'; }
  PD.esc = esc; PD.clone = clone; PD.uid = uid;

  // Tap: instant on touch (no 300 ms delay), works with a mouse, pressed state, optional hold.
  function tap(node, fn, hold) {
    var moved, held, timer, sx, sy;
    function unpress() { node.className = node.className.replace(/ down/g, ''); }
    node.addEventListener('touchstart', function (e) {
      moved = false; held = false; sx = e.touches[0].clientX; sy = e.touches[0].clientY;
      node.className += ' down';
      if (hold) timer = setTimeout(function () { held = true; unpress(); hold(e); }, 550);
    });
    node.addEventListener('touchmove', function (e) {
      if (Math.abs(e.touches[0].clientX - sx) + Math.abs(e.touches[0].clientY - sy) > 10) { moved = true; clearTimeout(timer); unpress(); }
    });
    node.addEventListener('touchend', function (e) {
      e.preventDefault(); clearTimeout(timer); unpress();
      if (!moved && !held) fn(e);
    });
    node.addEventListener('touchcancel', function () { clearTimeout(timer); unpress(); });
    node.addEventListener('click', function (e) { fn(e); });
  }
  PD.tap = tap;

  // ---------------------------------------------------------------- API
  var api = PD.api = {
    token: null,
    url: function (path, extra) { return path + '?k=' + api.token + (extra ? '&' + extra : ''); },
    req: function (method, path, body, cb, type, timeout) {
      var r = new XMLHttpRequest();
      r.open(method, path, true);
      if (body !== null && body !== undefined) r.setRequestHeader('Content-Type', type || 'application/x-www-form-urlencoded');
      r.onload = function () { if (cb) cb(r.status, r.responseText); };
      r.onerror = r.ontimeout = function () { if (cb) cb(0, ''); };
      if (timeout) r.timeout = timeout;
      r.send(body === undefined ? null : body);
    },
    get: function (path, extra, cb) { api.req('GET', api.url(path, extra), null, cb); },
    post: function (path, params, cb) {
      var parts = [];
      for (var k in params) parts.push(k + '=' + encodeURIComponent(params[k]));
      api.req('POST', api.url(path), parts.join('&'), cb);
    },
    json: function (path, extra, cb) {
      api.get(path, extra, function (s, t) { var j = null; try { j = s === 200 ? JSON.parse(t) : null; } catch (e) {} cb(j, s); });
    }
  };

  // ---------------------------------------------------------------- devices
  // stageH: logical height the deck is designed at (0 = native pixels). grid: [cols, rows] per density.
  var PROFILES = PD.PROFILES = {
    classic: { name: 'iPhone 4S', stageH: 320, minW: 480, maxW: 480, header: 42, foot: 4, pad: 12, gap: 8, font: 13, dotsInHeader: true, body: [14, 15], icon: 80,
               grid: { comfortable: [4, 3], compact: [6, 4] }, big: [3, 2], most: [7, 5], fx: false, tabs: false, dockH: 0, preview: [480, 320] },
    // The iPhone deck fills the whole screen; pad is the 47 pt safe area plus 12 (fit() measures the real one).
    phone:   { name: 'iPhone 17', stageH: 390, minW: 480, maxW: 960, header: 16, foot: 74, pad: 59, gap: 12, font: 15, body: [15, 15], icon: 66,
               grid: { comfortable: [7, 3], compact: [9, 4] }, big: [5, 2], most: [10, 5], fx: true, tabs: true, dockH: 0, preview: [844, 390] },
    tablet:  { name: 'iPad mini', stageH: 0, minW: 900, maxW: 4000, header: 62, foot: 20, pad: 20, gap: 12, font: 16, body: [16, 17], icon: 84,
               grid: { comfortable: [8, 5], compact: [10, 6] }, big: [6, 4], most: [12, 8], fx: true, tabs: true, dockH: 104, preview: [1133, 744] }
  };
  // Grid version 2 (Home Screen density: an icon's gap is about a quarter to a half of the icon). Layouts saved for the
  // version 1 grids are reflowed once, in reading order (PD.upgradeGrid).
  var GRID_V = 2, GRID_V1 = { classic: { comfortable: [4, 3], compact: [5, 3] }, phone: { comfortable: [7, 3], compact: [8, 3] }, tablet: { comfortable: [6, 4], compact: [8, 4] } };
  // A page's own grid, else the one for all pages, else the density's. [columns, rows]
  function gridOk(p, g) { return g && g.length === 2 && g[0] === Math.floor(g[0]) && g[1] === Math.floor(g[1]) && g[0] >= 2 && g[1] >= 1 && g[0] <= p.most[0] && g[1] <= p.most[1]; }
  PD.gridOf = function (kind, dev, pg) {
    var p = PROFILES[kind];
    return pg && gridOk(p, pg.grid) ? pg.grid : gridOk(p, dev.grid) ? dev.grid : p.grid[dev.density] || p.grid.compact;
  };
  PD.gridChoices = function (kind) { var p = PROFILES[kind]; return [p.big, p.grid.comfortable, p.grid.compact]; };
  // Items keep the places they had, so going back to the earlier grid puts everything back.
  PD.setGrid = function (kind, dev, pg, g, all) {
    var p = PROFILES[kind]; g = [Math.max(2, Math.min(p.most[0], g[0])), Math.max(1, Math.min(p.most[1], g[1]))];
    if (all) { dev.grid = g; each(dev.pages, function (o) { delete o.grid; }); } else pg.grid = g;
  };
  PD.SIZES = { s: [2, 1], m: [2, 2], l: [4, 2], w: [4, 1], t: [2, 6], x: [5, 4], b: [3, 1], f: [99, 99],
               v: [1, 3], g: [4, 3], c: [3, 2], n: [3, 3] };   // iPhone layouts only (not offered in the menus)
    // Tall and Full are clamped to the grid
  PD.SIZE_NAMES = { s: 'Small', m: 'Medium', l: 'Large', w: 'Bar', t: 'Tall', x: 'Extra Large', b: 'Slider', f: 'Full', v: 'Column', g: 'Tall Large', c: 'Medium Wide', n: 'Narrow List' };
  PD.sizeText = function (s) { return s === 'f' ? 'whole page' : PD.SIZES[s].join('×'); };
  PD.SIZE_ORDER = ['s', 'b', 'w', 'm', 't', 'l', 'x', 'f'];

  // Widget catalog (the Command Center lists these). modern: needs a recent iPhone/iPad (HTTPS camera).
  PD.WIDGETS = {
    clock:         { label: 'Clock', g: 'clock', tint: '#FF9230', sizes: 'swml', desc: 'Time and date; Large adds the weather.' },
    weather:       { label: 'Weather', g: 'cloudsun', tint: '#0091FF', sizes: 'swml', desc: 'Current conditions, high and low.' },
    calendar:      { label: 'Calendar', g: 'calendar', tint: '#FF4245', sizes: 'swmtlx', desc: 'Your next events from the Mac calendar.' },
    music:         { label: 'Now Playing', g: 'music', tint: '#FF375F', sizes: 'swml', desc: 'Spotify or Apple Music with controls.' },
    notifications: { label: 'Notifications', g: 'bell', tint: '#FF4245', sizes: 'swmtl', desc: 'Latest Mac notifications (WhatsApp, Claude…).' },
    mac:           { label: 'Mac Performance', g: 'chart', tint: '#0091FF', sizes: 'swml', desc: 'CPU, memory and disk.' },
    controls:      { label: 'Controls', g: 'sliders', tint: '#8E8E93', sizes: 'swml', desc: 'Volume, brightness and quick toggles.' },
    internet:      { label: 'Internet', g: 'wifi', tint: '#00D2E0', sizes: 'swml', desc: 'Speed test and live throughput.' },
    batteries:     { label: 'Batteries', g: 'battery', tint: '#30D158', sizes: 'swml', desc: 'AirPods, keyboard, mouse and more.' },
    timer:         { label: 'Focus Timer', g: 'timer', tint: '#FF9230', sizes: 'swml', desc: '25-minute focus and 5-minute breaks.' },
    bluetooth:     { label: 'Bluetooth', g: 'bluetooth', tint: '#0091FF', sizes: 'ml', desc: 'Connected and paired devices.' },
    whatsapp:      { label: 'WhatsApp', g: 'bubble', tint: '#25D366', sizes: 'swmtl', desc: 'Recent chats and messages from WhatsApp on the Mac; tap a chat to reply.' },
    ink:           { label: 'Notes', g: 'note', tint: '#FFCC00', sizes: 'wmtl', desc: 'Write with Apple Pencil; it becomes a note in Apple Notes (handwriting read on the Mac).' },
    claude:        { label: 'Claude', g: 'claude', tint: '#D97757', sizes: 'wmtl', desc: 'Ask a question, take a note, or open a project in Claude Code.' },
    youtube:       { label: 'YouTube', g: 'youtube', tint: '#FF0033', sizes: 'swml', desc: 'Mirrors the video playing in Chrome or Safari; play, seek, volume and tabs.' },
    mixer:         { label: 'Mixer', g: 'sliders', tint: '#0091FF', sizes: 'lx', desc: 'A volume slider for every app that plays sound (needs DeckTools on the Mac).' },
    volume:        { label: 'Volume', g: 'volup', tint: '#8E8E93', sizes: 'sbw', desc: 'One big volume slider.' },
    brightness:    { label: 'Brightness', g: 'sun', tint: '#FFD600', sizes: 'sbw', desc: 'One big slider for the Mac’s screen brightness.' },
    inputs:        { label: 'Monitor Input', g: 'input', tint: '#0091FF', sizes: 'lx', desc: 'Switch each monitor to another computer or cable.' },
    quota:         { label: 'Claude Usage', g: 'gauge', tint: '#D97757', sizes: 'swm', desc: 'How much of your Claude plan is used, and when it resets.' },
    usage:         { label: 'Claude API Value', g: 'gauge', tint: '#D97757', sizes: 'l', desc: 'What your Claude work would have cost through the API: today, 7 and 30 days, by model.' },
    claudecode:    { label: 'Claude Code', g: 'terminal', tint: '#D97757', sizes: 'swmtlx', desc: 'Your running Claude Code sessions: working, waiting for you, or done.' },
    webcam:        { label: 'Webcam', g: 'cam', tint: '#30D158', sizes: 'fl', desc: 'Live picture from the phone camera your Mac uses, with camera and mic switches and volume.' },
    camera:        { label: 'Camera & Mic', g: 'camera', tint: '#8E8E93', sizes: 'ml', modern: true, desc: 'Use this phone as the Mac’s webcam and mic.' }
  };

  PD.widgetIcon = function (k, px2) {   // squircle with the widget's glyph (galleries)
    var w = PD.WIDGETS[k]; return '<span class="wglyph" style="background:' + w.tint + '">' + '<svg' + SVG_ATTR + '>' + G[w.g] + '</svg></span>';
  };
  var G = {   // glyphs, 24×24 stroke icons
    moon: '<path d="M20 14.5A8 8 0 0 1 9.5 4 8 8 0 1 0 20 14.5z"/>',
    dark: '<circle cx="12" cy="12" r="8"/><path d="M12 4a8 8 0 0 1 0 16z" fill="currentColor"/>',
    cup: '<path d="M5 9h11v4a5.5 5.5 0 0 1-11 0z"/><path d="M16 10h1.5a2.5 2.5 0 0 1 0 5H16M8 2.5v3M11.5 2.5v3"/>',
    mic: '<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/>',
    micoff: '<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3M4 4l16 16"/>',
    split: '<rect x="3" y="5" width="18" height="14" rx="2.5"/><path d="M12 5v14"/>',
    fill: '<rect x="3" y="5" width="18" height="14" rx="2.5"/><path d="M8 9.5L6.5 8M16 9.5L17.5 8M8 14.5l-1.5 1.5M16 14.5l1.5 1.5"/>',
    play: '<path d="M7 4.5v15l12.5-7.5z" fill="currentColor"/>',
    pause: '<path d="M6 4h4v16H6zM14 4h4v16h-4z" fill="currentColor"/>',
    playpause: '<path d="M3 5v14l9-7z" fill="currentColor"/><path d="M15 5v14M20 5v14"/>',
    prev: '<path d="M6 5v14M19 5.5v13L9.5 12z" fill="currentColor"/>',
    next: '<path d="M18 5v14M5 5.5v13L14.5 12z" fill="currentColor"/>',
    volup: '<path d="M4 9h4l5-4v14l-5-4H4z"/><path d="M16.5 9a4 4 0 0 1 0 6M19 6.5a7.5 7.5 0 0 1 0 11"/>',
    audioout: '<rect x="5" y="3" width="14" height="18" rx="3"/><circle cx="12" cy="14" r="3.5"/><path d="M12 7h.01"/>',
    voldown: '<path d="M4 9h4l5-4v14l-5-4H4z"/><path d="M16.5 9a4 4 0 0 1 0 6"/>',
    sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M5.3 18.7l1.4-1.4M17.3 6.7l1.4-1.4"/>',
    sunlow: '<circle cx="12" cy="12" r="4"/><path d="M12 5.5v.5M12 18v.5M5.5 12h.5M18 12h.5"/>',
    gauge: '<path d="M4 17a8 8 0 1 1 16 0"/><path d="M12 17l4-5"/>',
    sleep: '<rect x="3" y="4" width="18" height="12" rx="2"/><path d="M8 20h8M10 8h4l-4 4h4"/>',
    shot: '<path d="M4 8V5.5A1.5 1.5 0 0 1 5.5 4H8M16 4h2.5A1.5 1.5 0 0 1 20 5.5V8M20 16v2.5a1.5 1.5 0 0 1-1.5 1.5H16M8 20H5.5A1.5 1.5 0 0 1 4 18.5V16"/><circle cx="12" cy="12" r="3"/>',
    cam: '<path d="M3 7h10a2 2 0 0 1 2 2v6a2 2 0 0 1-2 2H3z"/><path d="M15 10.5l6-3.5v10l-6-3.5"/>',
    flip: '<path d="M3 12a9 9 0 0 1 15.5-6.2L21 8M21 3v5h-5M21 12a9 9 0 0 1-15.5 6.2L3 16M3 21v-5h5"/>',
    bell: '<path d="M6 16V11a6 6 0 0 1 12 0v5l1.5 2h-15z"/><path d="M10 20.5a2 2 0 0 0 4 0"/>',
    claude: '<path d="M12 3v18M3 12h18M5.6 5.6l12.8 12.8M18.4 5.6L5.6 18.4" stroke-width="2.4"/>',
    house: '<path d="M4 11l8-6.5 8 6.5"/><path d="M6 9.5V19h4.5v-5h3v5H18V9.5"/>',
    briefcase: '<rect x="3.5" y="7" width="17" height="12" rx="2.5"/><path d="M9 7V5.5A1.5 1.5 0 0 1 10.5 4h3A1.5 1.5 0 0 1 15 5.5V7M3.5 12h17"/>',
    headphones: '<path d="M4 15v-3a8 8 0 0 1 16 0v3"/><rect x="3" y="14" width="4" height="6" rx="1.5"/><rect x="17" y="14" width="4" height="6" rx="1.5"/>',
    deaf: '<path d="M4 15v-3a8 8 0 0 1 16 0v3"/><rect x="3" y="14" width="4" height="6" rx="1.5"/><rect x="17" y="14" width="4" height="6" rx="1.5"/><path d="M4 4l16 16"/>',
    channel: '<path d="M4 8h13M13.5 4.500L17 8l-3.500 3.500M20 16H7M10.500 12.500L7 16l3.500 3.500"/>',
    bubble: '<path d="M12 4.5c4.7 0 8 3 8 6.8s-3.3 6.8-8 6.8c-1 0-2-.1-2.9-.4L5 19.5l1.2-3.4C4.8 14.9 4 13.2 4 11.3 4 7.5 7.3 4.5 12 4.5z"/>',
    desktop: '<rect x="3" y="4.5" width="18" height="12" rx="2"/><path d="M9 20h6M12 16.5V20"/>',
    input: '<rect x="3" y="4.5" width="18" height="12" rx="2"/><path d="M9 20h6M12 16.5V20M7.5 10.500h8M12.800 7.800l2.700 2.700-2.700 2.700"/>',
    inhdmi1: '<rect x="3" y="4.5" width="18" height="12" rx="2"/><path d="M9 20h6M12 16.5V20"/><text x="12" y="13.2" text-anchor="middle" font-size="7.5" font-weight="700" font-family="-apple-system,Helvetica,Arial,sans-serif" fill="currentColor" stroke="none">H1</text>',
    inhdmi2: '<rect x="3" y="4.5" width="18" height="12" rx="2"/><path d="M9 20h6M12 16.5V20"/><text x="12" y="13.2" text-anchor="middle" font-size="7.5" font-weight="700" font-family="-apple-system,Helvetica,Arial,sans-serif" fill="currentColor" stroke="none">H2</text>',
    indp: '<rect x="3" y="4.5" width="18" height="12" rx="2"/><path d="M9 20h6M12 16.5V20"/><text x="12" y="13.2" text-anchor="middle" font-size="7.5" font-weight="700" font-family="-apple-system,Helvetica,Arial,sans-serif" fill="currentColor" stroke="none">DP</text>',
    inusbc: '<rect x="3" y="4.5" width="18" height="12" rx="2"/><path d="M9 20h6M12 16.5V20"/><text x="12" y="13.2" text-anchor="middle" font-size="7.5" font-weight="700" font-family="-apple-system,Helvetica,Arial,sans-serif" fill="currentColor" stroke="none">C</text>',
    camera: '<path d="M4 8.5A1.5 1.5 0 0 1 5.5 7h2l1.5-2h6l1.5 2h2A1.5 1.5 0 0 1 20 8.5v9a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 17.5z"/><circle cx="12" cy="13" r="3.5"/>',
    sparkles: '<path d="M10 3.5l1.6 4.4L16 9.5l-4.4 1.6L10 15.5l-1.6-4.4L4 9.5l4.4-1.6z"/><path d="M17.5 14l.8 2.2 2.2.8-2.2.8-.8 2.2-.8-2.2-2.2-.8 2.2-.8z"/>',
    gamepad: '<path d="M6.5 8h11a4.5 4.5 0 0 1 4.3 5.8l-.9 3a2 2 0 0 1-3.4.7L15 15H9l-2.5 2.5a2 2 0 0 1-3.4-.7l-.9-3A4.5 4.5 0 0 1 6.5 8z"/><path d="M8 10.5v3M6.5 12h3"/>',
    film: '<rect x="3.5" y="5" width="17" height="14" rx="2.5"/><path d="M8 5v14M16 5v14M3.5 9.5H8M3.5 14.5H8M16 9.5h4.5M16 14.5h4.5"/>',
    book: '<path d="M4 5.5C6.5 4.5 9.5 4.5 12 6c2.5-1.5 5.5-1.5 8-.5v13c-2.5-1-5.5-1-8 .5-2.5-1.5-5.5-1.5-8-.5z"/><path d="M12 6v13"/>',
    heart: '<path d="M12 19s-7-4.4-7-9.4A3.9 3.9 0 0 1 12 7.4a3.9 3.9 0 0 1 7 2.2c0 5-7 9.4-7 9.4z"/>',
    star: '<path d="M12 4l2.4 5 5.4.6-4 3.7 1.1 5.4L12 16l-4.9 2.7 1.1-5.4-4-3.7 5.4-.6z"/>',
    bolt: '<path d="M13 3L5 13.5h6L10 21l8-10.5h-6z"/>',
    globe: '<circle cx="12" cy="12" r="8"/><path d="M4 12h16M12 4c2.5 2.2 3.5 5 3.5 8s-1 5.8-3.5 8c-2.5-2.2-3.5-5-3.5-8s1-5.8 3.5-8z"/>',
    music: '<path d="M9 17.5V6.5l10-2v11"/><circle cx="6.8" cy="17.5" r="2.2"/><circle cx="16.8" cy="15.5" r="2.2"/>',
    code: '<path d="M8.5 7.5L4 12l4.5 4.5M15.5 7.5L20 12l-4.5 4.5M13.5 5.5l-3 13"/>',
    terminal: '<rect x="3" y="4.5" width="18" height="15" rx="2.5"/><path d="M7 9.5l3 2.5-3 2.5M12.5 15h4.5"/>',
    brush: '<path d="M14.5 4.5l5 5-7 7-5-5z"/><path d="M7.5 11.5c-2 0-3.5 1.5-3.5 3.5 0 1.5-.5 2.5-1 3 3 .5 6-.5 6.5-3"/>',
    person: '<circle cx="12" cy="8.5" r="3.5"/><path d="M5 19.5c.8-3.3 3.6-5 7-5s6.2 1.7 7 5"/>',
    folder: '<path d="M3.5 7.5A1.5 1.5 0 0 1 5 6h4.5l2 2H19a1.5 1.5 0 0 1 1.5 1.5v8A1.5 1.5 0 0 1 19 19H5a1.5 1.5 0 0 1-1.5-1.5z"/>',
    calendar: '<rect x="4" y="5.5" width="16" height="14" rx="2.5"/><path d="M4 10h16M8.5 3.5v4M15.5 3.5v4"/>',
    chart: '<path d="M4 19.5h16M7 16v-5M12 16V7M17 16v-8"/>',
    battery: '<rect x="3" y="8" width="16" height="8" rx="2.5"/><path d="M21 11v2"/><rect x="5" y="10" width="8" height="4" rx="1" fill="currentColor" stroke="none"/>',
    wifi: '<path d="M4 9.5a12 12 0 0 1 16 0M7 12.8a7.5 7.5 0 0 1 10 0M10 16a3 3 0 0 1 4 0"/><circle cx="12" cy="18.8" r=".9" fill="currentColor"/>',
    timer: '<circle cx="12" cy="13" r="7"/><path d="M12 13V9.5M10 3.5h4M18 6.5l1.2-1.2"/>',
    sliders: '<path d="M5 8h9M18 8h1M5 16h1M10 16h9"/><circle cx="16" cy="8" r="2"/><circle cx="8" cy="16" r="2"/>',
    youtube: '<rect x="3" y="5.5" width="18" height="13" rx="3.5"/><path d="M10.5 9.5v5l4.2-2.5z" fill="currentColor"/>',
    waveform: '<path d="M4 11v2M7 8.5v7M10 5.5v13M13 8v8M16 10v4M19 11v2"/>',
    bluetooth: '<path d="M7.5 7.5l9 9-4.5 4V3.5l4.5 4-9 9"/>',
    clock: '<circle cx="12" cy="12" r="8"/><path d="M12 7.5V12l3 2"/>',
    cloud: '<path d="M7.5 18.5h9a4 4 0 0 0 .4-8 5.5 5.5 0 0 0-10.6 1.5A3.3 3.3 0 0 0 7.5 18.5z"/>',
    cloudsun: '<circle cx="8.5" cy="8.5" r="3"/><path d="M8.5 3v1M3 8.5h1M4.6 4.6l.7.7M12.4 4.6l-.7.7"/><path d="M9.5 19.5h7.5a3.5 3.5 0 0 0 .3-7 4.8 4.8 0 0 0-9.2 1.3 2.9 2.9 0 0 0 1.4 5.7z"/>',
    fog: '<path d="M4 9h16M6 13h12M4 17h16"/>',
    rain: '<path d="M7.5 14.5h9a3.8 3.8 0 0 0 .4-7.6 5.2 5.2 0 0 0-10 1.4 3.1 3.1 0 0 0 .6 6.2z"/><path d="M8.5 17.5l-1 2.5M12.5 17.5l-1 2.5M16.5 17.5l-1 2.5"/>',
    snow: '<path d="M7.5 14.5h9a3.8 3.8 0 0 0 .4-7.6 5.2 5.2 0 0 0-10 1.4 3.1 3.1 0 0 0 .6 6.2z"/><circle cx="8" cy="18.5" r=".9" fill="currentColor"/><circle cx="12" cy="19.5" r=".9" fill="currentColor"/><circle cx="16" cy="18.5" r=".9" fill="currentColor"/>',
    storm: '<path d="M7.5 14.5h9a3.8 3.8 0 0 0 .4-7.6 5.2 5.2 0 0 0-10 1.4 3.1 3.1 0 0 0 .6 6.2z"/><path d="M13 15.5l-2 3h3l-2 3"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    note: '<path d="M14 4H6a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-8"/><path d="M17.5 3.5l3 3L12 15l-4 1 1-4z"/>',
    send: '<path d="M12 19V5M6 11l6-6 6 6"/>',
    group: '<circle cx="9" cy="9" r="3"/><circle cx="16.5" cy="10" r="2.4"/><path d="M3.5 18.5c.6-2.8 2.8-4.5 5.5-4.5s4.9 1.7 5.5 4.5M14.5 14.6c.6-.3 1.3-.4 2-.4 2.2 0 3.8 1.4 4.2 3.6"/>',
    undo: '<path d="M9 7L4.5 11.5 9 16"/><path d="M5 11.5h9.5a5 5 0 0 1 0 10H12"/>',
    trash: '<path d="M5 7h14M10 7V5h4v2M7 7l1 12h8l1-12"/>',
    check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
    question: '<circle cx="12" cy="12" r="8.5"/><path d="M9.6 9.6a2.5 2.5 0 1 1 3.4 2.3c-.6.3-1 .8-1 1.5v.6"/><circle cx="12" cy="17" r=".9" fill="currentColor"/>',
    ellipsis: '<circle cx="6" cy="12" r="1.3" fill="currentColor"/><circle cx="12" cy="12" r="1.3" fill="currentColor"/><circle cx="18" cy="12" r="1.3" fill="currentColor"/>'
  };
  // Apple's SF Symbols replace the glyphs above when the Mac can draw them (symbols.js); these stay as the fallback.
  var SF = root.PD_SYMBOLS || {};
  for (var sfk in SF) if (sfk.indexOf('d_') !== 0) G[sfk] = SF[sfk];
  if (SF.desktop) each([['inhdmi1', 'H1'], ['inhdmi2', 'H2'], ['indp', 'DP'], ['inusbc', 'C']], function (m) {
    G[m[0]] = SF.desktop + '<text x="12" y="12.6" text-anchor="middle" font-size="8.2" font-weight="700" font-family="-apple-system,Helvetica" fill="currentColor" stroke="none">' + m[1] + '</text>';
  });
  PD.SF = SF;
  // Page icons the user can pick (Command Center); old emoji icons map onto these.
  PD.PAGE_ICONS = ['house', 'sun', 'briefcase', 'code', 'terminal', 'brush', 'headphones', 'music', 'bubble', 'person', 'film', 'gamepad', 'camera',
    'desktop', 'chart', 'book', 'heart', 'star', 'bolt', 'globe', 'folder', 'calendar', 'moon', 'sparkles'];
  var EMOJI_ICONS = { '🏠': 'house', '💼': 'briefcase', '🎧': 'headphones', '💬': 'bubble', '🖥': 'desktop', '🖥️': 'desktop', '☀️': 'sun', '☀': 'sun',
    '📷': 'camera', '✨': 'sparkles', '🎮': 'gamepad', '🎬': 'film', '🎵': 'music', '📚': 'book', '⭐️': 'star', '⚡️': 'bolt', '🌍': 'globe', '📁': 'folder' };
  PD.iconName = function (i) { return !i ? '' : G[i] ? i : EMOJI_ICONS[i] || ''; };
  PD.iconSvg = function (i) { var n = PD.iconName(i); return n ? '<svg' + SVG_ATTR + ' class="gly">' + G[n] + '</svg>' : ''; };
  PD.GLYPHS = G;

  // Action keys (large square keys). state: reads the on/off look from the Mac's data.
  PD.ACTIONS = {
    dark:       { label: 'Dark Mode', g: 'dark', state: function (c) { return c.dark; } },
    awake:      { label: 'Keep Awake', g: 'cup', state: function (c) { return c.awake; } },
    micmute:    { label: 'Mute Mac Mic', g: 'micoff', alert: true, state: function (c) { return c.micMuted; } },
    focus:      { label: 'Focus', g: 'moon' },
    leftright:  { label: 'Left & Right', g: 'split' },
    fill:       { label: 'Fill Window', g: 'fill' },
    playpause:  { label: 'Play / Pause', g: 'playpause' },
    prev:       { label: 'Previous', g: 'prev' },
    next:       { label: 'Next', g: 'next' },
    volup:      { label: 'Volume Up', g: 'volup' },
    voldown:    { label: 'Volume Down', g: 'voldown' },
    audioout:   { label: 'Sound Output', g: 'audioout' },
    briup:      { label: 'Brighter', g: 'sun' },
    bridown:    { label: 'Dimmer', g: 'sunlow' },
    speedtest:  { label: 'Speed Test', g: 'gauge' },
    sleep:      { label: 'Display Sleep', g: 'sleep' },
    rest:       { label: 'Screen Off', g: 'moon' },
    screenshot: { label: 'Screenshot', g: 'shot' },
    inhdmi1:    { label: 'Monitor HDMI 1', g: 'inhdmi1', old: true },
    inhdmi2:    { label: 'Monitor HDMI 2', g: 'inhdmi2', old: true },
    indp:       { label: 'Monitor DisplayPort', g: 'indp', old: true },
    inusbc:     { label: 'Monitor USB-C', g: 'inusbc', old: true },
    inputs:     { label: 'Monitor Input', g: 'input', modern: true },
    cam:        { label: 'Camera → Mac', g: 'cam', modern: true },
    mic:        { label: 'Mic → Mac', g: 'mic', modern: true }
  };

  // ---------------------------------------------------------------- shared state
  PD.data = {};                         // latest /stats
  PD.launcher = { selected: [], all: [] };
  PD.appByPath = function (p) { return find(PD.launcher.all, function (a) { return a.path === p; }); };
  PD.appByName = function (n) { return find(PD.launcher.all, function (a) { return a.name === n; }); };
  PD.iconUrl = function (path, big) { return api.url('/icon', 'path=' + encodeURIComponent(path) + (big ? '&px=440' : PD.iconPx ? '&px=' + PD.iconPx : '')); };
  PD.modern = 'isSecureContext' in root;

  // ---------------------------------------------------------------- default layout
  PD.defaultLayout = function (launcher) {
    var all = launcher.all || [];
    function app(a) { return { t: 'app', path: a.path, name: a.name }; }
    function named(names, max) {
      var out = [];
      each(names, function (n) { var a = find(all, function (x) { return x.name === n; }); if (a && out.length < (max || 99)) out.push(app(a)); });
      return out;
    }
    var picked = [];
    each(launcher.selected || [], function (p) { var a = find(all, function (x) { return x.path === p; }); if (a && a.name !== 'Claude' && picked.length < 7) picked.push(app(a)); });
    if (!picked.length) picked = named(['Safari', 'Mail', 'Messages', 'Notes', 'Calendar', 'Music', 'Finder'], 7);
    var work = named(['Notion', 'Slack', 'Linear', 'Figma', 'Visual Studio Code', 'Cursor', 'Xcode', 'Terminal', 'Mail', 'Calendar', 'Notes', 'Reminders', 'Obsidian', 'Microsoft Teams', 'zoom.us', 'Google Chrome', 'Arc', 'Safari']);
    var music = named(['Spotify', 'Music', 'Podcasts', 'SoundCloud', 'TIDAL', 'GarageBand', 'Logic Pro']);
    var fun = named(['WhatsApp', 'Messages', 'Discord', 'Telegram', 'FaceTime', 'TV', 'Netflix', 'Photos', 'Steam', 'Books', 'Prime Video', 'Photo Booth']);
    function w(name, s) { return { t: 'w', w: name, s: s }; }
    function a(name) { return { t: 'action', a: name }; }
    function page(name, glyph, items) { return { id: uid(), name: name, icon: glyph, shortcut: '', items: items }; }
    var claude = { t: 'claude' };
    return {
      v: 1, theme: 'auto', wallpaper: 'music', accent: 'auto', wallV: 1, glass: true,
      notifications: { enabled: true, preview: true, badges: true, banners: true, muted: [] },
      devices: {
        classic: { density: 'comfortable', labels: true, dock: { on: false, items: [] }, pages: [
          page('Home', 'house', picked.concat([claude, w('music', 'w')])),
          page('Today', 'sun', [w('calendar', 'm'), w('internet', 's'), w('batteries', 's'), a('dark'), a('speedtest'), a('micmute'), a('sleep')]),
          page('Work', 'briefcase', [w('calendar', 'm')].concat(work.slice(0, 9), [a('leftright'), a('fill')])),
          page('Music', 'headphones', [w('music', 'l')].concat(music.slice(0, 2), [a('prev'), a('playpause'), a('next'), a('voldown'), a('volup')])),
          page('Social', 'bubble', [w('notifications', 'm')].concat(fun.slice(0, 11))),
          page('Mac', 'desktop', [w('controls', 'l'), w('mac', 'w')]),
          page('Webcam', 'cam', [w('webcam', 'f')])
        ] },
        phone: { density: 'compact', labels: true, dock: { on: false, items: [] }, pages: [
          page('Home', 'house', [w('clock', 'm'), w('music', 'l')].concat(picked.slice(0, 4), [claude], picked.slice(4), [w('batteries', 's'), w('internet', 's')])),
          page('Work', 'briefcase', [w('calendar', 'm'), w('notifications', 'm')].concat(work.slice(0, 12), [w('timer', 's'), a('leftright'), a('fill')])),
          page('Music', 'headphones', [w('music', 'l'), w('controls', 'm')].concat(music.slice(0, 2), [a('prev'), a('playpause'), a('next'), a('voldown'), a('volup'), a('briup'), a('bridown')])),
          page('Social', 'bubble', [w('notifications', 'm')].concat(fun.slice(0, 18))),
          page('Camera', 'camera', [w('camera', 'l'), a('cam'), a('mic'), a('micmute'), a('screenshot'), claude, a('dark'), a('focus'), a('awake')]),
          page('Mac', 'desktop', [w('controls', 'l'), w('mac', 'm'), w('batteries', 's'), w('internet', 's'), a('sleep'), a('speedtest'), a('dark'), a('awake')]),
          page('Webcam', 'cam', [w('webcam', 'f')])
        ] },
        tablet: { density: 'compact', labels: true, dock: { on: true, items: picked.concat([claude, a('cam'), a('mic')]) }, pages: [
          page('Home', 'house', [w('clock', 'l'), w('music', 'l'), w('calendar', 'm'), w('mac', 'm'), w('controls', 'm'), w('internet', 's'), w('batteries', 's')]),
          page('Work', 'briefcase', [w('calendar', 'l'), w('notifications', 'l'), w('timer', 'm')].concat(work.slice(0, 12), [a('leftright'), a('fill')])),
          page('Music', 'headphones', [w('music', 'l'), w('controls', 'l')].concat(music.slice(0, 4), [a('prev'), a('playpause'), a('next'), a('voldown'), a('volup'), a('briup'), a('bridown'), a('dark')])),
          page('Social', 'bubble', [w('notifications', 'l'), w('weather', 'm'), w('clock', 'm')].concat(fun.slice(0, 16))),
          page('Mac', 'desktop', [w('mac', 'l'), w('controls', 'l'), w('bluetooth', 'l'), w('internet', 'm'), w('batteries', 'm')]),
          page('Webcam', 'cam', [w('webcam', 'f')])
        ] }
      }
    };
  };

  // ---------------------------------------------------------------- grid packing
  PD.sizeOf = function (item) { return item.t === 'w' ? PD.SIZES[item.s] || PD.SIZES.m : item.t === 'action' && item.s === 's' ? PD.SIZES.s : [1, 1]; };
  // Items may carry pos: [col, row], a spot the user chose (iOS-style free placement). Pinned items keep
  // their spot; the rest flow into the first free cells, in order. Overflowing items are reported, not drawn.
  function emptyGrid(rows, cols) { var g = [], r, c; for (r = 0; r < rows; r++) { g[r] = []; for (c = 0; c < cols; c++) g[r][c] = false; } return g; }
  function fits(occ, r0, c0, w, h, rows, cols) {
    if (r0 < 0 || c0 < 0 || r0 + h > rows || c0 + w > cols) return false;
    for (var y = r0; y < r0 + h; y++) for (var x = c0; x < c0 + w; x++) if (occ[y][x]) return false;
    return true;
  }
  function mark(occ, r0, c0, w, h) { for (var y = r0; y < r0 + h; y++) for (var x = c0; x < c0 + w; x++) occ[y][x] = true; }
  function dims(item, cols, rows) { var sz = PD.sizeOf(item); return [Math.min(sz[0], cols), Math.min(sz[1], rows)]; }
  PD.pack = function (items, cols, rows) {
    var occ = emptyGrid(rows, cols), out = [], r, c;
    each(items, function (item, i) {
      var p = item.pos, d = dims(item, cols, rows);
      if (p && fits(occ, p[1], p[0], d[0], d[1], rows, cols)) { mark(occ, p[1], p[0], d[0], d[1]); out[i] = { i: i, item: item, r: p[1], c: p[0], w: d[0], h: d[1], pinned: true }; }
    });
    each(items, function (item, i) {
      if (out[i]) return;
      var d = dims(item, cols, rows), spot = null;
      for (r = 0; r <= rows - d[1] && !spot; r++) for (c = 0; c <= cols - d[0] && !spot; c++) if (fits(occ, r, c, d[0], d[1], rows, cols)) spot = [r, c];
      if (!spot) { out[i] = { i: i, item: item, overflow: true }; return; }
      mark(occ, spot[0], spot[1], d[0], d[1]);
      out[i] = { i: i, item: item, r: spot[0], c: spot[1], w: d[0], h: d[1] };
    });
    out.free = [];
    for (r = 0; r < rows; r++) for (c = 0; c < cols; c++) if (!occ[r][c]) out.free.push([r, c]);
    return out;
  };
  PD.upgradeGrid = function (layout) {
    for (var kind in layout.devices) {
      var dev = layout.devices[kind], was = GRID_V1[kind], now = PROFILES[kind] && PROFILES[kind].grid;
      if (!was || dev.gridV === GRID_V) continue;
      dev.gridV = GRID_V;
      var o = was[dev.density] || was.compact, n = now[dev.density] || now.compact;
      if (o[0] === n[0] && o[1] === n[1]) continue;
      each(dev.pages, function (pg) {
        var order = PD.pack(pg.items, o[0], o[1]).slice().sort(function (a, b) {
          return (a.overflow ? 1 : 0) - (b.overflow ? 1 : 0) || (a.overflow ? a.i - b.i : a.r - b.r || a.c - b.c);
        });
        pg.items = order.map(function (pl) { delete pl.item.pos; return pl.item; });
        PD.pinAll(pg.items, n[0], n[1]);
      });
    }
    return layout;
  };
  // Freeze every item where it currently sits, so moving one never reshuffles the others.
  PD.pinAll = function (items, cols, rows) {
    each(PD.pack(items, cols, rows), function (pl) { if (pl.overflow) delete pl.item.pos; else pl.item.pos = [pl.c, pl.r]; });
  };
  // Move like iOS: the item takes the spot; a same-size item there swaps into its old spot,
  // anything else it covers slides to the nearest free spot.
  PD.moveItem = function (items, idx, c, r, cols, rows) {
    PD.pinAll(items, cols, rows);
    var it = items[idx], d = dims(it, cols, rows);
    c = Math.max(0, Math.min(cols - d[0], c)); r = Math.max(0, Math.min(rows - d[1], r));
    var old = it.pos; it.pos = [c, r];
    var hit = items.filter(function (o) {
      if (o === it || !o.pos) return false;
      var od = dims(o, cols, rows);
      return o.pos[0] < c + d[0] && o.pos[0] + od[0] > c && o.pos[1] < r + d[1] && o.pos[1] + od[1] > r;
    });
    if (hit.length === 1 && old) {
      var hd = dims(hit[0], cols, rows);
      if (hd[0] === d[0] && hd[1] === d[1]) { hit[0].pos = old; return; }
    }
    var occ = emptyGrid(rows, cols);
    each(items, function (o) { if (o.pos && hit.indexOf(o) < 0) { var od = dims(o, cols, rows); mark(occ, o.pos[1], o.pos[0], od[0], od[1]); } });
    each(hit, function (o) {
      var od = dims(o, cols, rows), from = o.pos, best = null, bd = 1e9;
      for (var y = 0; y <= rows - od[1]; y++) for (var x = 0; x <= cols - od[0]; x++) if (fits(occ, y, x, od[0], od[1], rows, cols)) {
        var dist = Math.abs(x - from[0]) + Math.abs(y - from[1]) * 1.2;
        if (dist < bd) { bd = dist; best = [x, y]; }
      }
      if (best) { o.pos = best; mark(occ, best[1], best[0], od[0], od[1]); } else delete o.pos;
    });
  };
  // Add to the first free spot (and pin it there). Returns false when the page is full.
  PD.addItem = function (items, item, cols, rows) {
    PD.pinAll(items, cols, rows);
    items.push(item);
    var pl = PD.pack(items, cols, rows)[items.length - 1];
    if (pl.overflow) { items.pop(); return false; }
    item.pos = [pl.c, pl.r];
    return true;
  };
  // What a page has no room for goes to a new page after it, with the same grid.
  PD.spill = function (dev, i, over) {
    var pg = dev.pages[i], fresh = { id: PD.uid(), name: pg.name + ' 2', icon: pg.icon, shortcut: '', items: over.map(function (n) { var it = pg.items[n]; delete it.pos; return it; }) };
    if (pg.grid) fresh.grid = pg.grid.slice();
    pg.items = pg.items.filter(function (_, n) { return over.indexOf(n) < 0; });
    dev.pages.splice(i + 1, 0, fresh);
  };
  PD.saveLayout = function (layout, cb) {
    api.req('POST', api.url('/layout'), JSON.stringify(layout), function (s, t) {
      var j = {}; try { j = JSON.parse(t); } catch (e) {}
      if (s === 200 && j.version) PD.live.layoutVersion = j.version;   // our own save: no reload
      if (cb) cb(s === 200);
    }, 'application/json');
  };

  // ---------------------------------------------------------------- clock text (no Intl on iOS 9)
  var DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  var MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  // The Mac's wall clock. skew: how far this device's clock is off; off: the Mac's time zone, in minutes east of UTC.
  // Both are remembered, so the time stays right while the Mac is away.
  var macTime = { skew: +store('mac-skew') || 0, off: store('mac-off') === null ? -new Date().getTimezoneOffset() : +store('mac-off'), zone: 0 };
  PD.setMacTime = function (now, off) {
    if (!now) return;
    var skew = now - Date.now();
    if (Math.abs(skew - macTime.skew) > 1500) { macTime.skew = skew; store('mac-skew', String(Math.round(skew))); }
    if (off !== macTime.off) { macTime.off = off; store('mac-off', String(off)); }
    macTime.zone = off + new Date().getTimezoneOffset();   // for /clients: how far this device's zone is from the Mac's
  };
  /** A Date whose local fields (getHours, getDate…) read as the Mac's time: for showing, not for calculating. It is built from
      the fields themselves, because a page that stays open keeps formatting in the zone the phone had when it was opened. */
  PD.macDate = function (ms) {
    var u = new Date((ms === undefined ? Date.now() + macTime.skew : ms) + macTime.off * 60000);
    return new Date(u.getUTCFullYear(), u.getUTCMonth(), u.getUTCDate(), u.getUTCHours(), u.getUTCMinutes(), u.getUTCSeconds());
  };
  // 12 or 24 hours, as this device writes them.
  var H12 = (function () { var t = new Date(2020, 0, 1, 15, 5).toLocaleTimeString(); return /3[:.]05/.test(t) && !/1[3-9]|2[0-3]/.test(t.split(/[:.]/)[0]); })();
  PD.timeParts = function (d) {
    var h = d.getHours(), m = ('0' + d.getMinutes()).slice(-2);
    return { time: (H12 ? h % 12 || 12 : ('0' + h).slice(-2)) + ':' + m, ampm: H12 ? (h < 12 ? 'AM' : 'PM') : '',
             long: DAYS[d.getDay()] + ' · ' + d.getDate() + ' ' + MONTHS[d.getMonth()],
             short: DAYS[d.getDay()].slice(0, 3) + ' ' + d.getDate() + ' ' + MONTHS[d.getMonth()].slice(0, 3) };
  };
  function hm(ms) { var p = PD.timeParts(PD.macDate(ms)); return p.time + (p.ampm ? ' ' + p.ampm.toLowerCase() : ''); }

  // ---------------------------------------------------------------- Mac commands
  var deckToast = function () {};
  function control(cmd, value, cb) {
    var body = { cmd: cmd }; if (value !== undefined) body.value = value.toFixed(3);
    api.post('/control', body, function (s, t) { var j = {}; try { j = JSON.parse(t); } catch (e) {} if (cb) cb(j, s); setTimeout(PD.refresh, 450); });
  }
  function media(cmd) { api.post('/media', { cmd: cmd }, cmd === 'open' ? null : function () { if (!musicNow.live) setTimeout(PD.refresh, 450); }); }
  // The Mac answers this request the moment the song changes, so the deck doesn't wait for its next look.
  var musicNow = { v: -1, at: 0, live: false };
  PD.followMusic = function () {
    api.req('GET', api.url('/music', 'v=' + musicNow.v), null, function (s, t) {
      var j = null; try { j = s === 200 ? JSON.parse(t) : null; } catch (e) {}
      if (!j) { musicNow.live = false; setTimeout(PD.followMusic, 4000); return; }
      var fresh = musicNow.v !== j.v; musicNow.live = true; musicNow.v = j.v;
      if (fresh) { musicNow.at = Date.now(); PD.data.music = j.music; if (PD.current && PD.data.mac) PD.current.update(PD.data); }
      PD.followMusic();
    }, null, 26000);
  };
  function launch(path, name) { api.post('/launch', { path: path }, function (s) { deckToast(s === 200 ? 'Opening ' + (name || 'app') : 'Launch failed'); }); }
  function tile(cmd, done) {
    control(cmd, undefined, function (j) {
      deckToast(j.ok ? done : j.error === 'accessibility' ? 'Allow Redeck in Privacy & Security → Accessibility' : 'The front app has no window to arrange');
    });
  }
  var ctl = function () { return (PD.data.controls) || {}; };
  PD.runAction = function (name) {
    var c = ctl();
    switch (name) {
      case 'dark': c.dark = !c.dark; control('dark'); deckToast(c.dark ? 'Dark mode on' : 'Dark mode off'); break;
      case 'awake': c.awake = !c.awake; control('awake'); deckToast(c.awake ? 'Mac stays awake' : 'Normal sleep'); break;
      case 'micmute': c.micMuted = !c.micMuted; control('micmute'); deckToast(c.micMuted ? 'Mac microphone muted' : 'Mac microphone on'); break;
      case 'focus': control('focus', undefined, function (j) { deckToast(j.ok ? 'Focus toggled' : 'Create the “Redeck Focus” shortcut on the Mac'); }); break;
      case 'leftright': tile('leftright', 'Windows arranged left & right'); break;
      case 'fill': tile('fill', 'Window filled'); break;
      case 'playpause': case 'next': case 'prev': media(name === 'prev' ? 'previous' : name); break;
      case 'volup': case 'voldown':
        if (c.volume === undefined) { deckToast('Start Spotify or Music to change the volume here'); break; }
        c.volume = Math.max(0, Math.min(1, c.volume + (name === 'volup' ? .0625 : -.0625))); control('volume', c.volume);
        deckToast('Volume ' + Math.round(c.volume * 100) + '%'); break;
      case 'audioout': if (PD.current && PD.current.kind === 'phone') { PD.current.soundSheet(); break; } control('output', undefined, function (j) { if (j.ok) PD.outName = j.name; deckToast(j.ok ? 'Sound: ' + j.name : 'No other sound output'); }); break;
      case 'briup': case 'bridown':
        var b = c.brightness === undefined ? .5 : c.brightness;
        c.brightness = Math.max(0, Math.min(1, b + (name === 'briup' ? .0625 : -.0625))); control('brightness', c.brightness);
        deckToast('Brightness ' + Math.round(c.brightness * 100) + '%'); break;
      case 'speedtest': api.post('/speedtest', {}, function () { deckToast('Running a speed test (~20 s)'); }); break;
      case 'sleep': control('sleepdisplay'); break;
      case 'rest': if (PD.current) PD.current.rest('black'); break;   // this device's screen, not the Mac's
      case 'screenshot': control('screenshot'); deckToast('Drag to capture on the Mac'); break;
      case 'inhdmi1': case 'inhdmi2': case 'indp': case 'inusbc':
        api.post('/control', { cmd: 'input', input: name.slice(2) }, function (st, t) {
          // The monitor stops listening to the Mac once it shows another input, so the Mac can't switch it back:
          // with Auto Scan on, it returns by itself when the other device turns off.
          if (name === 'inusbc') deckToast('Turn the other device off: the monitor comes back to the Mac by itself');
          else deckToast(/true/.test(t) ? PD.ACTIONS[name].label : 'No external monitor answered');
        }); break;
      case 'inputs': if (PD.current && PD.current.kind === 'phone') PD.current.inputSheet(); else deckToast('Switch monitor inputs from the iPhone'); break;
      case 'cam': PD.media.toggleCam(); break;
      case 'mic': PD.media.toggleMic(); break;
    }
  };

  // ---------------------------------------------------------------- camera + mic → Mac (modern only)
  // Secure WebSocket messages: 1 type byte + payload. 'H' token, 'V' JPEG frame, 'A' 16 kHz mono s16le PCM.
  // Ports: plain http = base, https = base+2, secure WebSocket = base+3.
  PD.media = (function () {
    var secure = location.protocol === 'https:', here = Number(location.port || (secure ? 443 : 80));
    var httpPort = secure ? here - 2 : here;
    var ws = null, cam = null, mic = null, facing = 'user', frameTimer = null, encoding = false, actx = null, node = null;
    var listeners = [], video = el('video');
    video.setAttribute('playsinline', ''); video.muted = true; video.autoplay = true;
    var m = {
      httpPort: httpPort, video: video,
      get cam() { return !!cam; }, get mic() { return !!mic; }, get facing() { return facing; },
      ready: function () { return ws && ws.readyState === 1; },
      secureUrl: function () { return 'https://' + location.hostname + ':' + (httpPort + 2) + '/#k=' + api.token; },
      on: function (fn) { listeners.push(fn); },
      toggleCam: function () { if (cam) stopCam(); else startCam(); },
      toggleMic: function () { if (mic) stopMic(); else startMic(); },
      flip: function () { facing = facing === 'user' ? 'environment' : 'user'; if (cam) { stopCam(); startCam(); } emit(); deckToast(facing === 'user' ? 'Front camera' : 'Back camera'); }
    };
    function emit() { each(listeners, function (fn) { fn(); }); }
    function pack(t, bytes) { var b = new Uint8Array(bytes.length + 1); b[0] = t.charCodeAt(0); b.set(bytes, 1); return b.buffer; }
    function open() {
      if (ws) return;
      ws = new WebSocket('wss://' + location.hostname + ':' + (httpPort + 3) + '/');
      ws.binaryType = 'arraybuffer';
      ws.onopen = function () { ws.send(pack('H', new TextEncoder().encode(api.token))); emit(); };
      ws.onclose = function () { ws = null; emit(); if (cam || mic) setTimeout(open, 2000); };
    }
    function needSecure() { if (root.isSecureContext) return false; deckToast('Camera & mic need the secure page (see the Camera widget)'); return true; }
    function sendFrame() {
      if (!m.ready() || encoding || ws.bufferedAmount > 500000 || !video.videoWidth) return;
      var c = sendFrame.c || (sendFrame.c = el('canvas'));
      c.width = 1280; c.height = Math.round(1280 * video.videoHeight / video.videoWidth);
      c.getContext('2d').drawImage(video, 0, 0, c.width, c.height);
      encoding = true;
      c.toBlob(function (b) {
        if (!b) { encoding = false; return; }
        b.arrayBuffer().then(function (ab) { encoding = false; if (m.ready()) ws.send(pack('V', new Uint8Array(ab))); });
      }, 'image/jpeg', 0.62);
    }
    function startCam() {
      if (needSecure()) return;
      navigator.mediaDevices.getUserMedia({ video: { facingMode: facing, width: { ideal: 1280 }, height: { ideal: 720 } }, audio: false }).then(function (s) {
        cam = s; video.srcObject = s; video.play(); open(); frameTimer = setInterval(sendFrame, 1000 / 18); emit();
        deckToast('Camera → Mac (OBS: /camera.mjpg)');
      }, function () { deckToast('Camera blocked: allow it for this page'); });
    }
    function stopCam() { clearInterval(frameTimer); if (cam) cam.getTracks().forEach(function (t) { t.stop(); }); cam = null; video.srcObject = null; emit(); }
    function startMic() {
      if (needSecure()) return;
      var AC = root.AudioContext || root.webkitAudioContext;
      actx = new AC();   // created inside the tap so iOS lets it run
      navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true }, video: false }).then(function (s) {
        mic = s;
        var src = actx.createMediaStreamSource(s), ratio = actx.sampleRate / 16000;
        node = actx.createScriptProcessor(4096, 1, 1);
        node.onaudioprocess = function (e) {
          if (!m.ready()) return;
          var input = e.inputBuffer.getChannelData(0), n = Math.floor(input.length / ratio), out = new Int16Array(n);
          for (var i = 0; i < n; i++) {   // average each window: a cheap low-pass while downsampling to 16 kHz
            var a = Math.floor(i * ratio), b = Math.floor((i + 1) * ratio), sum = 0;
            for (var j = a; j < b; j++) sum += input[j];
            var v = sum / Math.max(1, b - a);
            out[i] = v < -1 ? -32768 : v > 1 ? 32767 : v * 32767;
          }
          ws.send(pack('A', new Uint8Array(out.buffer)));
        };
        src.connect(node); node.connect(actx.destination);
        open(); emit(); deckToast('Mic → Mac (choose “BlackHole 2ch”)');
      }, function () { deckToast('Microphone blocked: allow it for this page'); actx.close(); actx = null; });
    }
    function stopMic() {
      if (node) node.disconnect();
      if (mic) mic.getTracks().forEach(function (t) { t.stop(); });
      if (actx) actx.close();
      mic = node = actx = null; emit();
    }
    return m;
  })();

  // ---------------------------------------------------------------- focus timer: one for all decks. The Mac keeps it, in its Clock app when it can.
  var timer = { min: 25, total: 25 * 60, end: 0, left: 25 * 60, run: false, state: '', clock: false, hold: 0,
    remaining: function () { return timer.run ? Math.max(0, (timer.end - Date.now()) / 1000) : timer.left; },
    shown: function () { return Math.floor(timer.remaining() + .5); },   // the nearest second, as the Mac's Clock shows it
    act: function (what, min, done) {
      timer.hold = Date.now() + 12000;   // answers already on their way still carry the old state
      if (what === 'start') { timer.state = 'running'; timer.run = true; timer.clock = true; timer.total = min * 60; timer.end = Date.now() + min * 60000; }
      else if (what === 'pause') { timer.left = timer.remaining(); timer.run = false; timer.state = 'paused'; }
      else if (what === 'resume') { timer.end = Date.now() + timer.left * 1000; timer.run = true; timer.state = 'running'; }
      else { timer.run = false; timer.state = ''; timer.left = timer.total = timer.min * 60; }
      api.post('/timer', { 'do': what, minutes: min || '' }, function (st, t) {
        var j = {}; try { j = JSON.parse(t); } catch (x) {}
        timer.hold = 0; timer.sync(j.timer, true);
        if (!j.ok) deckToast(j.error === 'clock' ? 'Clock on the Mac did not answer' : 'The timer did not change');
        if (done) done(j);
      });
      if (PD.current) PD.current.timerScreen();
    },
    toggle: function () { timer.act(timer.state === 'running' ? 'pause' : timer.state === 'paused' ? 'resume' : timer.state ? 'stop' : 'start', timer.state ? 0 : timer.min); },
    set: function (min) { if (timer.state) return; timer.min = min; timer.left = timer.total = min * 60; },
    sync: function (t) {
      if (Date.now() < timer.hold) return;
      var was = timer.state;
      if (!t) { if (was) { timer.run = false; timer.state = ''; timer.left = timer.total = timer.min * 60; } }
      else {
        var end = Date.now() + t.left * 1000;
        // Every answer is late by its time on the way, so the earliest end heard for this run is the closest one.
        if (!timer.run || t.state !== 'running' || t.end !== timer.mac || end < timer.end) timer.end = end;
        timer.mac = t.end;
        timer.state = t.state; timer.run = t.state === 'running'; timer.left = t.left; timer.total = t.total || 1; timer.clock = t.clock;
      }
      if (timer.state === was || !PD.current) return;
      if (timer.state === 'done' && PD.current.kind !== 'phone') deckToast('Time is up');
      if (!was || timer.state === 'done') PD.current.tfAway = false;   // a new timer, or one that ran out, comes up by itself
      PD.current.timerScreen(); PD.current.status();
    },
    check: function () {} };

  // ---------------------------------------------------------------- widgets
  // build(el, size, ctx) fills the tile and returns { update(data), tick() }. ctx: { w, h, fs, edit, deck, item }.
  var BICON = {
    phone: '<rect x="7" y="2" width="10" height="20" rx="2.5"/>', laptop: '<rect x="4" y="5" width="16" height="10" rx="1.5"/><path d="M2 19h20"/>',
    keyboard: '<rect x="2" y="6" width="20" height="12" rx="2.5"/><path d="M7 14h10"/>', mouse: '<rect x="7" y="3" width="10" height="18" rx="5"/><path d="M12 6v3"/>',
    trackpad: '<rect x="3" y="4" width="18" height="16" rx="3"/>', headphones: '<path d="M4 15v-3a8 8 0 0 1 16 0v3"/><rect x="3" y="14" width="4" height="6" rx="1.5"/><rect x="17" y="14" width="4" height="6" rx="1.5"/>',
    'case': '<rect x="4" y="7" width="16" height="12" rx="4"/><path d="M4 11h16"/>',
    gamepad: '<path d="M6.5 8h11a4.5 4.5 0 0 1 4.3 5.8l-.9 3a2 2 0 0 1-3.4.7L15 15H9l-2.5 2.5a2 2 0 0 1-3.4-.7l-.9-3A4.5 4.5 0 0 1 6.5 8z"/>',
    watch: '<rect x="6" y="6" width="12" height="12" rx="3.5"/><path d="M9 6l.5-3h5l.5 3M9 18l.5 3h5l.5-3"/>'
  };
  for (var bk in BICON) if (SF['d_' + bk]) BICON[bk] = SF['d_' + bk];
  function batteryList(d) {
    var chips = [];
    each(d.batteries || [], function (b) {
      if (b.kind === 'laptop') return;   // the Mac running Redeck is left out
      chips.push(b);
      if (b['case'] !== undefined) chips.push({ kind: 'case', level: b['case'], name: (b.name || '') + ' case' });
    });
    if (PD.phoneBattery) chips.unshift(PD.phoneBattery);
    return chips;
  }
  function levelClass(b) { return b.charging ? 'chg' : b.level <= 20 ? 'low' : b.level <= 40 ? 'mid' : ''; }
  function rows(ctx, perRowEm, reservedEm) { return Math.max(1, Math.floor((ctx.h / ctx.fs - (reservedEm || 0)) / perRowEm)); }
  // WMO weather code → SF-style glyph, colored like SF Symbols' multicolor set
  function wicon(code, day) {
    var n = code === undefined ? 'cloudsun' : !day && code <= 2 ? 'moon' : code === 0 ? 'sun' : code <= 2 ? 'cloudsun' : code === 3 ? 'cloud' :
      code <= 48 ? 'fog' : code <= 67 || (code >= 80 && code <= 82) ? 'rain' : code <= 86 ? 'snow' : 'storm';
    var c = { sun: 'var(--yellow)', cloudsun: 'var(--yellow)', moon: 'var(--label)', cloud: 'var(--label)', fog: 'var(--label2)', rain: 'var(--cyan)', snow: 'var(--label)', storm: 'var(--yellow)' }[n];
    return '<svg' + SVG_ATTR + ' class="wx-ic" style="color:' + c + '">' + G[n] + '</svg>';
  }

  var W = {};

  W.clock = function (e, s) {
    if (s === 'w') {
      e.innerHTML = '<div class="row grow"><div class="grow"><div class="t num"></div></div><div class="side"><div class="d" style="margin:0"></div><div class="wx" style="margin-top:.2em"></div></div></div>';
      var bar = function () {
        var tp = PD.timeParts(PD.macDate()), w = PD.data.weather || {};
        q(e, '.t').innerHTML = esc(tp.time) + (tp.ampm ? '<small>' + esc(tp.ampm) + '</small>' : '');
        q(e, '.d').textContent = tp.long;
        if (w.temp !== undefined) q(e, '.wx').innerHTML = wicon(w.code, w.day) + ' ' + Math.round(w.temp) + '° ' + esc(w.summary || '');
      };
      return { update: bar, tick: bar };
    }
    e.innerHTML = s === 'l'
      ? '<div class="row grow" style="-webkit-align-items:flex-end;align-items:flex-end"><div class="grow"><div class="t num"></div><div class="d"></div></div>' +
        '<div class="side"><div class="row" style="-webkit-justify-content:flex-end;justify-content:flex-end"><span class="ic" style="font-size:2em;margin-right:.2em"></span><span class="wt num"></span></div><div class="wx ws"></div><div class="wx wc muted"></div></div></div>'
      : '<div class="t num"></div><div><div class="d"></div>' + (s === 'm' ? '<div class="wx" style="margin-top:.4em"></div>' : '') + '</div>';
    function upd() {
      var tp = PD.timeParts(PD.macDate()), w = PD.data.weather || {};
      q(e, '.t').innerHTML = esc(tp.time) + (tp.ampm ? '<small>' + esc(tp.ampm) + '</small>' : '');
      q(e, '.d').textContent = s === 's' ? tp.short : tp.long;
      if (s === 'm' && w.temp !== undefined) q(e, '.wx').innerHTML = wicon(w.code, w.day) + ' ' + Math.round(w.temp) + '° ' + esc(w.summary || '');
      if (s === 'l' && w.temp !== undefined) {
        q(e, '.ic').innerHTML = wicon(w.code, w.day); q(e, '.wt').textContent = Math.round(w.temp) + '°';
        q(e, '.ws').textContent = (w.summary || '') + '  H ' + Math.round(w.high) + '° L ' + Math.round(w.low) + '°';
        q(e, '.wc').textContent = w.city || '';
      }
    }
    return { update: upd, tick: upd };
  };

  W.weather = function (e, s) {
    e.innerHTML = s === 's' || s === 'w'
      ? '<div class="row grow"><span class="ic"></span><span class="tp num"></span><div class="grow"><div class="sm ell"></div><div class="hl ell"></div></div></div>'
      : s === 'm'
      ? '<h3 class="city">Weather</h3><div class="row"><span class="tp num grow"></span><span class="ic"></span></div><div class="grow"></div><div class="sm ell"></div><div class="hl ell"></div>'
      : '<div class="row grow"><div class="grow col" style="height:100%"><h3 class="city">Weather</h3><span class="tp num"></span><div class="grow"></div><div class="sm ell"></div><div class="hl ell"></div></div><span class="ic"></span></div>';
    return { update: function (d) {
      var w = d.weather || {};
      if (w.temp === undefined) { q(e, '.sm').textContent = 'Loading weather…'; return; }
      q(e, '.ic').innerHTML = wicon(w.code, w.day);
      q(e, '.tp').textContent = Math.round(w.temp) + '°';
      q(e, '.sm').textContent = w.summary || '';
      q(e, '.hl').textContent = 'H ' + Math.round(w.high) + '°  L ' + Math.round(w.low) + '°' + (w.rain ? ' · Rain ' + Math.round(w.rain) + '%' : '');
      var c = q(e, '.city'); if (c) c.textContent = w.city || 'Weather';
    } };
  };

  W.calendar = function (e, s, ctx) {
    var small = s === 's' || s === 'w';
    e.innerHTML = (small ? '' : '<h3>Up next</h3>') + '<div class="list grow"></div>';
    var list = q(e, '.list'), n = s === 's' ? 1 : s === 'w' ? 2 : rows(ctx, 2.6, 1.6), key = '';
    if (small) list.style.cssText = 'display:-webkit-flex;display:flex;-webkit-align-items:center;align-items:center';
    return { update: function (d) {
      var a = d.agenda || {};
      if (a.status === 'denied') { list.innerHTML = '<div class="empty">Allow Calendar for Redeck in Privacy &amp; Security.</div>'; return; }
      if (a.status !== 'ok') return;
      var evs = (a.events || []).slice(0, n), now = Date.now() + macTime.skew, today = PD.macDate().toDateString();
      var k = JSON.stringify(evs) + Math.floor(now / 60000); if (k === key) return; key = k;
      if (!evs.length) { list.innerHTML = '<div class="empty">Nothing else today</div>'; return; }
      list.innerHTML = evs.map(function (ev) {
        var live = !ev.allDay && ev.start <= now && ev.end > now, other = PD.macDate(ev.start).toDateString() !== today;
        return '<div class="ev row"><span class="bar" style="background:' + esc(ev.color) + '"></span>' +
          '<div class="grow"><div class="nm ell">' + esc(ev.title) + '</div><div class="tm num">' +
          (ev.allDay ? 'All day' : (other ? 'Tomorrow ' : '') + esc(hm(ev.start)) + ' – ' + esc(hm(ev.end))) + '</div></div>' +
          (live ? '<span class="now">Now</span>' : '') + '</div>';
      }).join('');
    } };
  };

  var NOTE = '<svg' + SVG_ATTR + ' class="ph-gly">' + G.music + '</svg>';
  W.music = function (e, s, ctx) {
    var btn = function (cls, g) { return '<div class="mb press ' + cls + '">' + icon(G[g]) + '</div>'; };
    var ctl = '<div class="row btns">' + btn('prev', 'prev') + btn('play', 'play') + btn('next', 'next') + '</div>';
    e.innerHTML = '<div class="mbg"></div><div class="min ' + (s === 'l' ? 'row' : 'col') + '">' + (
      s === 's' ? '<div class="row grow"><div class="art">' + NOTE + '</div><div class="meta grow"><div class="ti ell"></div><div class="ar ell"></div></div>' + btn('play', 'play') + '</div>'
      : s === 'w' ? '<div class="row grow"><div class="art">' + NOTE + '</div><div class="meta grow"><div class="ti ell"></div><div class="ar ell"></div><div class="prog"><i></i></div></div>' + btn('prev', 'prev') + btn('play', 'play') + btn('next', 'next') + '</div>'
      : s === 'm' ? '<div class="row"><div class="art">' + NOTE + '</div><div class="meta grow"><div class="ti ell"></div><div class="ar ell"></div></div></div><div class="grow"></div><div class="prog"><i></i></div><div class="grow"></div>' + ctl
      // Title and artist read as one group; the timeline is a second group and the buttons a third, each a clear step apart.
      : '<div class="art">' + NOTE + '</div><div class="col grow player"><div class="meta"><div class="ti ell"></div><div class="ar ell"></div></div><div class="prog"><i></i></div><div class="row muted num times"><span class="pos grow">0:00</span><span class="dur">0:00</span></div>' + ctl + '</div>'
    ) + '</div>';
    if (s === 'l' || s === 'w') { var art = q(e, '.art'), side = Math.floor(ctx.h - 2 * ctx.pad); px(art, { marginRight: s === 'l' ? Math.max(16, ctx.pad) : 12, width: side, height: side, lineHeight: side }); art.style.fontSize = '2.4em'; }
    var track = { playing: false, position: 0, duration: 0, at: 0 }, artKey = null;
    function setPlay(on) { each(e.querySelectorAll('.mb.play'), function (b) { var g = on ? 'pause' : 'play'; if (b.getAttribute('data-g') !== g) { b.setAttribute('data-g', g); b.innerHTML = icon(G[g]); } }); }
    function tick() {
      var pos = Math.min(track.duration, track.position + (track.playing ? (Date.now() - track.at) / 1000 : 0));
      var p = q(e, '.prog i'); if (p) p.style.width = track.duration ? pos / track.duration * 100 + '%' : '0';
      var a = q(e, '.pos'); if (a) { a.textContent = mmss(pos); q(e, '.dur').textContent = mmss(track.duration); }
    }
    if (!ctx.edit) {
      each(e.querySelectorAll('.mb.play'), function (b) { tap(b, function () { track.playing = !track.playing; setPlay(track.playing); media('playpause'); }); });
      var nx = q(e, '.mb.next'), pv = q(e, '.mb.prev');
      if (nx) tap(nx, function () { media('next'); });
      if (pv) tap(pv, function () { media('previous'); });
      tap(q(e, '.meta'), function () { media('open'); deckToast('Opening the player on the Mac'); });
    }
    return { tick: tick, update: function (d) {
      var mu = d.music || {};
      q(e, '.ti').textContent = mu.title || 'Nothing playing';
      q(e, '.ar').textContent = mu.title ? (mu.artist || '') + (mu.app && s !== 's' ? ' · ' + mu.app : '') : 'Spotify or Apple Music';
      track = { playing: !!mu.playing, position: mu.position || 0, duration: mu.duration || 0, at: Date.now() };
      setPlay(track.playing);
      var key = mu.id && mu.hasArt ? mu.id : '';
      if (key !== artKey) {
        artKey = key;
        var bg = key ? 'url("' + api.url('/artwork', 'id=' + encodeURIComponent(key)) + '")' : '';
        var a = q(e, '.art'); a.style.backgroundImage = bg; a.innerHTML = key ? '' : NOTE;
        q(e, '.mbg').style.backgroundImage = bg;
      }
      tick();
    } };
  };

  function ringHtml(id, label, color, sizeEm) {
    return '<div class="ring" data-r="' + id + '"><div style="position:relative;width:' + sizeEm + 'em;height:' + sizeEm + 'em;margin:0 auto">' +
      '<svg width="100%" height="100%" viewBox="0 0 40 40"><circle class="bg" cx="20" cy="20" r="17"/><circle class="fg" cx="20" cy="20" r="17" stroke="' + color + '" stroke-dasharray="106.8" stroke-dashoffset="106.8"/></svg>' +
      '<b class="num" style="top:50%;margin-top:-.6em;font-size:' + (sizeEm / 4.2).toFixed(2) + 'em">–</b></div><span>' + label + '</span></div>';
  }
  W.mac = function (e, s) {
    if (s === 's' || s === 'w') {
      e.innerHTML = '<div class="bars col grow" style="-webkit-justify-content:center;justify-content:center">' +
        ['cpu:CPU:#64d2ff', 'mem:MEM:#ffd60a', 'disk:SSD:#30d158'].map(function (x) {
          var p = x.split(':'); return '<div class="br row" data-b="' + p[0] + '"><em>' + p[1] + '</em><div class="bt grow"><i style="width:0;background:' + p[2] + '"></i></div><b class="num">–</b></div>';
        }).join('') + '</div>';
    } else {
      var size = s === 'l' ? 5.2 : 3.4;
      e.innerHTML = '<h3>Mac</h3><div class="rings row grow">' + ringHtml('cpu', 'CPU', '#64d2ff', size) + ringHtml('mem', 'Memory', '#ffd60a', size) + ringHtml('disk', 'Disk', '#30d158', size) + '</div>';
    }
    return { update: function (d) {
      var p = (d.controls || {}).perf || {};
      each(['cpu', 'mem', 'disk'], function (k) {
        if (p[k] === undefined) return;
        var v = Math.round(p[k]), r = q(e, '[data-r="' + k + '"]'), b = q(e, '[data-b="' + k + '"]');
        if (r) { q(r, '.fg').setAttribute('stroke-dashoffset', (106.8 * (1 - v / 100)).toFixed(1)); q(r, 'b').textContent = v + '%'; }
        if (b) { q(b, 'i').style.width = v + '%'; q(b, 'b').textContent = v + '%'; }
      });
    } };
  };

  var TOGGLES = {
    focus: ['moon', 'focus'], dark: ['dark', ''], awake: ['cup', ''], micmute: ['micoff', 'alert'], leftright: ['split', ''], fill: ['fill', '']
  };
  function slider(sl, cmd, vertical, ctx) {
    var fill = q(sl, 'i'), state = { value: .5, dragging: false }, last = 0;
    var send = typeof cmd === 'function' ? cmd : function (v) { control(cmd, v); };
    state.set = function (v) { state.value = v; fill.style[vertical ? 'height' : 'width'] = Math.max(0, v * 100) + '%'; };
    if (ctx.edit) return state;
    function at(x, y) {
      var r = sl.getBoundingClientRect();
      var v = vertical ? 1 - (y - r.top) / r.height : (x - r.left) / r.width;
      v = Math.max(0, Math.min(1, v)); state.set(v);
      if (Date.now() - last > 90) { last = Date.now(); send(v); }
    }
    sl.addEventListener('touchstart', function (ev) { ev.stopPropagation(); state.dragging = true; at(ev.touches[0].clientX, ev.touches[0].clientY); });
    sl.addEventListener('touchmove', function (ev) { ev.preventDefault(); ev.stopPropagation(); at(ev.touches[0].clientX, ev.touches[0].clientY); });
    sl.addEventListener('touchend', function (ev) { ev.stopPropagation(); state.dragging = false; send(state.value); });
    sl.addEventListener('mousedown', function (ev) {
      state.dragging = true; at(ev.clientX, ev.clientY);
      function mv(e2) { at(e2.clientX, e2.clientY); }
      function up() { state.dragging = false; send(state.value); document.removeEventListener('mousemove', mv); document.removeEventListener('mouseup', up); }
      document.addEventListener('mousemove', mv); document.addEventListener('mouseup', up);
    });
    return state;
  }
  W.controls = function (e, s, ctx) {
    var names = s === 's' ? ['dark', 'awake', 'micmute', 'focus'] : s === 'm' ? ['dark', 'awake', 'micmute', 'focus'] : ['focus', 'dark', 'awake', 'micmute', 'leftright', 'fill'];
    var tg = names.map(function (n) { return '<div class="ctl press ' + TOGGLES[n][1] + '" data-t="' + n + '" title="' + esc(PD.ACTIONS[n].label) + '">' + icon(G[TOGGLES[n][0]]) + '</div>'; }).join('');
    var sv = function (cls, cmd, g) { return '<div class="sld ' + cls + '" data-s="' + cmd + '"><i></i>' + icon(G[g]) + '</div>'; };
    if (s === 's') e.innerHTML = '<div class="row grow" style="-webkit-justify-content:space-around;justify-content:space-around">' + tg + '</div>';
    else if (s === 'w') e.innerHTML = '<div class="row grow">' + tg.replace(/class="ctl/g, 'style="margin-right:.5em" class="ctl') + sv('h', 'volume', 'volup').replace('class="sld h"', 'class="sld h grow"') + '</div>';
    else if (s === 'm') e.innerHTML = sv('h', 'volume', 'volup') + sv('h', 'brightness', 'sun') + '<div class="row" style="-webkit-justify-content:space-between;justify-content:space-between">' + tg + '</div>';
    else {
      e.innerHTML = '<div class="row grow"><div class="tgs row grow" style="height:100%;margin-right:.8em">' + tg + '</div>' +
        sv('v', 'volume', 'volup') + '<div style="width:.6em"></div>' + sv('v', 'brightness', 'sun') + '</div>';
      each(e.querySelectorAll('.tgs .ctl'), function (t) {   // fixed 3 × 2 grid
        var cell = el('div', 'cell'); t.parentNode.insertBefore(cell, t); cell.appendChild(t);
      });
      each(e.querySelectorAll('.sld.v'), function (v) { v.style.width = '3.2em'; v.style.height = '100%'; });
    }
    var sliders = {};
    each(e.querySelectorAll('.sld'), function (sl) { sliders[sl.getAttribute('data-s')] = { el: sl, st: slider(sl, sl.getAttribute('data-s'), /\bv\b/.test(sl.className), ctx) }; });
    if (!ctx.edit) each(e.querySelectorAll('.ctl'), function (t) { tap(t, function () { PD.runAction(t.getAttribute('data-t')); setTimeout(function () { upd(PD.data); }, 0); }); });
    function upd(d) {
      var c = d.controls || {};
      each(e.querySelectorAll('.ctl'), function (t) {
        var a = PD.ACTIONS[t.getAttribute('data-t')], on = !!(a.state && a.state(c));
        t.className = t.className.replace(/ on\b/g, '') + (on ? ' on' : '');
      });
      each(['volume', 'brightness'], function (k) {
        var sl = sliders[k]; if (!sl) return;
        sl.el.className = sl.el.className.replace(/ off\b/g, '') + (c[k] === undefined ? ' off' : '');
        if (!sl.st.dragging && c[k] !== undefined) sl.st.set(c[k]);
      });
    }
    return { update: upd };
  };

  function drawSpark(c, hist, color) {
    var w = c.clientWidth * 2, h = c.clientHeight * 2;
    if (!w || !h) return;
    if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
    var g = c.getContext('2d'); g.clearRect(0, 0, w, h);
    if (!hist || hist.length < 2) return;
    var max = 1; each(hist, function (v) { if (v > max) max = v; });
    g.beginPath();
    each(hist, function (v, i) { var x = i * w / (hist.length - 1), y = h - 3 - v / max * (h - 6); if (i) g.lineTo(x, y); else g.moveTo(x, y); });
    g.strokeStyle = color; g.lineWidth = 2.5; g.lineJoin = 'round'; g.stroke();
    g.lineTo(w, h); g.lineTo(0, h); g.closePath();
    var gr = g.createLinearGradient(0, 0, 0, h); gr.addColorStop(0, 'rgba(100,210,255,.35)'); gr.addColorStop(1, 'rgba(100,210,255,0)');
    g.fillStyle = gr; g.fill();
  }
  W.internet = function (e, s, ctx) {
    var nums = '<div class="big num"><span class="arrow">↓</span> <span class="dn">–</span><small>Mbps</small></div><div class="sub num"><span class="arrow up">↑</span> <span class="upv">–</span> Mbps · <span class="pg">–</span> ms</div>';
    e.innerHTML = s === 's' ? '<div class="col grow" style="-webkit-justify-content:center;justify-content:center">' + nums + '</div>'
      : s === 'w' ? '<div class="row grow"><div class="col" style="-webkit-justify-content:center;justify-content:center">' + nums + '</div><canvas class="spark grow"></canvas></div>'
      : s === 'm' ? '<h3 class="nt">Internet</h3>' + nums + '<canvas class="spark grow"></canvas>'
      : '<div class="row grow"><div class="col" style="height:100%;margin-right:1em"><h3 class="nt">Internet</h3>' + nums + '<div class="grow"></div><div class="sub muted">Tap to test</div></div><canvas class="spark grow" style="height:100%"></canvas></div>';
    if (s === 'l') e.querySelector('.big').style.fontSize = '2.6em';
    if (!ctx.edit) tap(e, function () { PD.runAction('speedtest'); });
    return { update: function (d) {
      var sp = d.speed || {};
      q(e, '.dn').textContent = sp.down !== undefined ? fmt(sp.down) : '–';
      q(e, '.upv').textContent = sp.up !== undefined ? fmt(sp.up) : '–';
      q(e, '.pg').textContent = sp.ping !== undefined ? Math.round(sp.ping) : '–';
      var t = q(e, '.nt'); if (t) t.textContent = sp.running ? 'Testing…' : 'Internet';
      var c = q(e, 'canvas'); if (c) drawSpark(c, (d.net || {}).history, '#64d2ff');
    } };
  };

  W.batteries = function (e, s, ctx) {
    e.innerHTML = (s === 's' || s === 'w' ? '' : '<h3>Batteries</h3>') + '<div class="list grow ' + (s === 'l' ? 'col' : 'chips row') + '"></div>';
    var list = q(e, '.list'), max = s === 's' ? 4 : s === 'w' ? 8 : s === 'm' ? 2 * rows(ctx, 1.9, 2) : rows(ctx, 1.75, 2.2), key = '';
    return { update: function (d) {
      var chips = batteryList(d).slice(0, max), k = JSON.stringify(chips); if (k === key) return; key = k;
      if (!chips.length) { list.innerHTML = '<div class="empty">No devices reporting</div>'; return; }
      list.innerHTML = chips.map(function (b) {
        var cls = levelClass(b);
        if (s === 'l') return '<div class="bl row">' + icon(BICON[b.kind] || BICON.keyboard) + '<span class="grow ell">' + esc(b.name || b.kind) + '</span>' +
          '<span class="bt"><i style="width:' + b.level + '%;background:' + (cls === 'low' ? 'var(--red)' : cls === 'mid' ? 'var(--yellow)' : 'var(--green)') + '"></i></span><b class="num ' + cls + '">' + b.level + '%</b></div>';
        return '<div class="chip" title="' + esc(b.name) + '">' + icon(BICON[b.kind] || BICON.keyboard) + '<span class="num ' + cls + '">' + b.level + '%</span></div>';
      }).join('');
    } };
  };

  W.timer = function (e, s, ctx) {
    var size = s === 'l' ? 6.4 : 4.6;
    e.innerHTML = s === 's' || s === 'w'
      ? '<div class="row grow" style="width:100%"><span class="tl num grow">25:00</span>' + (s === 'w' ? '<span class="pill mt">25 min</span>' : '') + '<span class="pill go">Start</span></div>'
      : '<div style="position:relative;width:' + size + 'em;height:' + size + 'em"><svg width="100%" height="100%" viewBox="0 0 40 40" style="transform:rotate(-90deg);-webkit-transform:rotate(-90deg)">' +
        '<circle cx="20" cy="20" r="17" fill="none" stroke="var(--track)" stroke-width="3"/><circle class="fg" cx="20" cy="20" r="17" fill="none" stroke="var(--coral)" stroke-width="3" stroke-linecap="round" stroke-dasharray="106.8" stroke-dashoffset="106.8"/></svg>' +
        '<span class="tl num" style="position:absolute;left:0;right:0;top:50%;margin-top:-.6em;text-align:center;font-size:' + (size / 4).toFixed(2) + 'em">25:00</span></div>' +
        '<div>' + (s === 'l' ? '<span class="pill m25 on">Focus 25</span><span class="pill m5">Break 5</span>' : '<span class="pill mt">25 min</span>') + '<span class="pill go">Start</span></div>';
    if (!ctx.edit) {
      tap(q(e, '.go'), function () { timer.toggle(); tick(); });
      var a = q(e, '.m25'), b = q(e, '.m5'), mt = q(e, '.mt');
      if (a) { tap(a, function () { timer.set(25); tick(); }); tap(b, function () { timer.set(5); tick(); }); }
      if (mt) tap(mt, function () { timer.set(timer.min === 25 ? 5 : 25); tick(); });
    }
    function tick() {
      timer.check();
      var left = timer.remaining();
      q(e, '.tl').textContent = mmss(left);
      q(e, '.go').textContent = timer.run ? 'Pause' : timer.state === 'paused' ? 'Resume' : timer.state ? 'Done' : 'Start';
      var fg = q(e, '.fg'); if (fg) fg.setAttribute('stroke-dashoffset', (106.8 * left / timer.total).toFixed(1));
      var a2 = q(e, '.m25'); if (a2) { a2.className = 'pill m25' + (timer.min === 25 ? ' on' : ''); q(e, '.m5').className = 'pill m5' + (timer.min === 5 ? ' on' : ''); }
      var mt2 = q(e, '.mt'); if (mt2) mt2.textContent = timer.min + ' min';
    }
    return { tick: tick, update: tick };
  };

  W.notifications = function (e, s, ctx) {
    var small = s === 's' || s === 'w';
    e.innerHTML = (small ? '' : '<div class="row" style="-webkit-flex:none;flex:none"><h3 class="grow">Notifications</h3><h3 class="clr" style="color:var(--accent);margin-left:.8em">Clear</h3></div>') + '<div class="list grow"></div>';
    var list = q(e, '.list'), n = s === 's' ? 1 : s === 'w' ? 2 : rows(ctx, s === 'l' ? 2.9 : 2.6, 2.2), key = '';
    if (small) list.style.cssText = 'display:-webkit-flex;display:flex;-webkit-align-items:center;align-items:center';
    var clr = q(e, '.clr');
    if (clr && !ctx.edit) tap(clr, function () { api.post('/notifications/clear', {}, function () { setTimeout(PD.refresh, 200); }); });
    if (!ctx.edit) list.addEventListener('click', function (ev) {
      var r = closest(ev.target, 'data-path', list); if (r && r.getAttribute('data-path')) launch(r.getAttribute('data-path'), r.getAttribute('data-app'));
    });
    return { update: function (d) {
      var notes = d.notes || {}, items = (notes.items || []).slice(0, n), k = JSON.stringify(items) + notes.access + Math.floor(Date.now() / 60000);
      if (k === key) return; key = k;
      if (!items.length) {
        list.innerHTML = '<div class="empty">' + (notes.access === 'denied' ? 'Only badges for now: give Redeck Full Disk Access to see messages.' : 'No notifications') + '</div>';
        return;
      }
      list.innerHTML = items.map(function (it) {
        var img = it.path ? '<img src="' + esc(PD.iconUrl(it.path)) + '">' : '<span class="nfb">' + icon(G.bell) + '</span>';
        var body = it.body || it.sub || '';
        return '<div class="nrow row" data-path="' + esc(it.path) + '" data-app="' + esc(it.app) + '">' + img +
          '<div class="grow"><div class="row"><span class="nt ell grow">' + esc(it.title || it.app) + '</span><span class="na">' + ago(it.at) + '</span></div>' +
          (!small && body ? '<div class="nb ell">' + esc(body) + '</div>' : small ? '<div class="nb ell">' + esc(body || it.app) + '</div>' : '') + '</div></div>';
      }).join('');
    } };
  };

  W.camera = function (e, s, ctx) {
    if (!PD.modern || ctx.edit || !root.isSecureContext) {
      e.innerHTML = ctx.edit || !PD.modern
        ? '<div class="setup"><b>Camera &amp; Mic</b><br>' + (ctx.edit ? 'Live on the device: stream this phone’s camera and mic to the Mac.' : 'Needs a newer iPhone or iPad.') + '</div>'
        : '<div class="setup"><b>One-time setup for camera &amp; mic</b><br>1. <a href="/redeck.mobileconfig">Download the Redeck profile</a> and install it in Settings.<br>' +
          '2. Settings → General → About → Certificate Trust Settings → turn on Redeck CA.<br>3. Open the <a href="' + esc(PD.media.secureUrl()) + '">secure deck</a> and add it to the Home Screen.</div>';
      return { update: function () {} };
    }
    e.innerHTML = '<div class="vbox"></div><div class="off">Camera off</div><span class="live">LIVE</span><div class="cbtns">' +
      '<span class="ctl press cam">' + icon(G.cam) + '</span><span class="ctl press mic">' + icon(G.mic) + '</span><span class="ctl press flip">' + icon(G.flip) + '</span></div>';
    tap(q(e, '.cam'), function () { PD.media.toggleCam(); });
    tap(q(e, '.mic'), function () { PD.media.toggleMic(); });
    tap(q(e, '.flip'), function () { PD.media.flip(); });
    function upd() {
      var m = PD.media, v = m.video;
      if (m.cam && v.parentNode !== q(e, '.vbox')) q(e, '.vbox').appendChild(v);
      v.className = m.facing === 'user' ? 'mirror' : '';
      q(e, '.off').style.display = m.cam ? 'none' : '';
      q(e, '.live').style.display = m.cam && m.ready() ? 'block' : 'none';
      q(e, '.cam').className = 'ctl press cam' + (m.cam ? ' on' : '');
      q(e, '.mic').className = 'ctl press mic' + (m.mic ? ' on' : '');
    }
    PD.media.on(upd);
    return { update: upd };
  };

  // What the Mac's apps see from the phone camera, plus its switches (they act on the Mac: see PhoneMediaServer).
  // The stream runs only while this page is in front, so it costs nothing on the others.
  var BLANK = 'data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw==';
  W.webcam = function (e, s, ctx) {
    var sw = function (k, g, name) { return '<div class="wsw press" data-k="' + k + '"><span class="ctl">' + icon(G[g]) + '</span><span class="wl"><b class="ell">' + name + '</b><span class="ws ell"></span></span></div>'; };
    var sl = function (k, g, name) { return '<div class="wv"><div class="wt ell">' + name + '</div><div class="sld h" data-s="' + k + '" title="' + name + '"><i></i>' + icon(G[g]) + '</div></div>'; };
    e.innerHTML = '<div class="pic"><img alt="" src="' + BLANK + '"><div class="msg"></div><span class="live">LIVE</span></div>' +
      '<div class="side"><div class="sws">' + sw('camera', 'cam', 'Camera') + sw('mic', 'mic', 'Mic') + '</div>' +
      sl('volume', 'volup', 'Speaker') + sl('webcammiclevel', 'mic', 'Mic volume') + '</div>';
    // item.turn: 180 for a phone mounted the other way up. Only this preview turns; OBS has its own rotation.
    if (ctx.item && ctx.item.turn === 180) q(e, '.pic').className += ' turned';
    var img = q(e, 'img'), off = q(e, '.msg'), badge = q(e, '.live'), on = false, beat = 0, watch = null, run = null;
    var deck = ctx.deck, page = deck ? deck.renderPage : 0, sliders = {};
    each(e.querySelectorAll('.sld'), function (x) { sliders[x.getAttribute('data-s')] = { el: x, st: slider(x, x.getAttribute('data-s'), false, ctx) }; });
    function stop() { if (on) { on = false; img.src = BLANK; clearInterval(watch); } }
    function start() {
      stop(); on = true; beat = Date.now();
      img.src = api.url('/camera.mjpg', (PD.modern ? '' : 'fps=8&') + 't=' + beat);   // the 4S also films: half the frames is plenty
      watch = setInterval(function () { if (!document.body.contains(img)) stop(); }, 2000);   // the deck was redrawn
    }
    img.onerror = function () { if (on) { on = false; clearInterval(watch); } };   // the next tick tries again
    function st() { return PD.data.webcam || {}; }
    function keep() { stream(); badge.style.display = on && img.naturalWidth > 1 ? 'block' : 'none'; }   // LIVE only once a frame is drawn
    function stream() {
      var w = st(), front = !ctx.edit && deck.page === page && !document.hidden;
      if (!front || !w.camera || !w.cameraLive) { stop(); return; }
      // Reconnect after Redeck restarted, or after this device slept (timers stop and the connection dies).
      if (!on || run !== w.run || Date.now() - beat > 5000) { run = w.run; start(); }
      beat = Date.now();
    }
    function upd() {
      var w = st(), c = PD.data.controls || {}, pic = w.camera && w.cameraLive;
      off.innerHTML = icon(G.cam) + '<div>' + (ctx.edit ? 'Live picture' : w.camera === false ? 'Camera off' : 'Waiting for the phone’s camera') + '</div>';
      off.style.display = pic && !ctx.edit ? 'none' : ''; img.style.display = pic && !ctx.edit ? '' : 'none';
      each(e.querySelectorAll('.wsw'), function (b) {
        var k = b.getAttribute('data-k'), v = w[k] !== false;
        b.className = 'wsw press' + (v ? ' on' : ''); q(b, '.ctl').className = 'ctl' + (v ? ' on' : '');
        q(b, '.ws').textContent = !v ? 'Off' : ctx.edit || w[k + 'Live'] ? 'On' : 'No signal';
      });
      var vals = { volume: c.volume, webcammiclevel: w.micLevel };
      for (var k in vals) {
        var x = sliders[k], known = vals[k] !== undefined;
        x.el.className = 'sld h' + (known || ctx.edit ? '' : ' off');
        if (!x.st.dragging && known) x.st.set(vals[k]);
      }
      if (!ctx.edit) q(e, '.wt').textContent = c.volume === undefined ? 'Speaker: start Spotify or Music' : 'Speaker';
      keep();
    }
    if (!ctx.edit) each(e.querySelectorAll('.wsw'), function (b) {
      tap(b, function () {
        var k = b.getAttribute('data-k'), w = PD.data.webcam || (PD.data.webcam = {}), v = w[k] === false;
        w[k] = v; control(k === 'camera' ? 'webcam' : 'webcammic', v ? 1 : 0); upd();
      });
    });
    return { update: upd, tick: keep };
  };

  W.bluetooth = function (e, s, ctx) {
    e.innerHTML = '<h3>Bluetooth</h3><div class="list grow"><div class="empty">Loading…</div></div>';
    var list = q(e, '.list'), n = rows(ctx, 1.9, 2.2), last = 0;
    function load() {
      last = Date.now();
      api.json('/bluetooth', '', function (j) {
        if (!j) { list.innerHTML = '<div class="empty">Could not read Bluetooth devices.</div>'; return; }
        var all = (j.connected || []).map(function (d) { d.on = true; return d; }).concat(j.paired || []).slice(0, n);
        list.innerHTML = all.map(function (d) {
          var lv = [d.left !== undefined ? 'L ' + d.left + '%' : '', d.right !== undefined ? 'R ' + d.right + '%' : '', d.battery !== undefined ? d.battery + '%' : ''].filter(function (x) { return x; }).join(' · ');
          return '<div class="bt-row row' + (d.on ? '' : ' off') + '">' + icon(BICON[d.kind] || BICON.headphones) + '<span class="grow ell">' + esc(d.name) + '</span>' + (lv ? '<span class="lv num">' + lv + '</span>' : '') + '</div>';
        }).join('') || '<div class="empty">No Bluetooth devices.</div>';
      });
    }
    return { update: function () { if (Date.now() - last > 60000) load(); } };
  };
  // YouTube in Chrome/Safari on the Mac: live frame (or thumbnail), title, progress, controls, volume and tab switching.
  W.youtube = function (e, s, ctx) {
    var b = function (cls, g, extra) { return '<div class="mb press ' + cls + '" data-c="' + cls + '">' + icon(G[g]) + (extra || '') + '</div>'; };
    var back = '<div class="mb press back" data-c="back">' + icon(G.back10 || '<path d="M11 7l-5 5 5 5M18 7l-5 5 5 5" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>') + '</div>';
    var fwd = '<div class="mb press forward" data-c="forward">' + icon(G.fwd10 || '<path d="M6 7l5 5-5 5M13 7l5 5-5 5" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/>') + '</div>';
    var ctlRow = '<div class="row btns">' + back + b('playpause play', 'play') + fwd + (s === 'l' || s === 'm' ? b('next', 'next') : '') + '</div>';
    var meta = '<div class="meta grow"><div class="ti ell">YouTube</div><div class="ar ell"></div></div>';
    var shot = '<div class="shot"><img alt=""><span class="yt-ph">' + icon(G.youtube) + '</span></div>';
    e.innerHTML = s === 's' ? '<div class="row grow">' + shot + meta + b('playpause play', 'play') + '</div>'
      : s === 'w' ? '<div class="row grow">' + shot + '<div class="col grow">' + meta + '<div class="prog"><i></i></div></div><div style="width:.6em"></div>' + back + b('playpause play', 'play') + fwd + '</div>'
      : s === 'm' ? shot + '<div class="row" style="margin-top:.5em">' + meta + '</div>' + ctlRow
      : '<div class="row grow" style="-webkit-align-items:stretch;align-items:stretch">' + shot + '<div class="col grow" style="margin-left:1em;min-width:0">' + meta +
        '<div class="prog"><i></i></div><div class="row l2 num" style="font-size:.7em;margin-top:.3em"><span class="pos grow">0:00</span><span class="dur">0:00</span></div>' +
        '<div class="grow"></div>' + ctlRow + '<div class="sld h yv"><i></i>' + icon(G.volup) + '</div><div class="yt-tabs"></div></div></div>';
    var st = {}, last = 0, at = 0, vol = null;
    if (s === 'l') {
      var sh = q(e, '.shot'); var sw = Math.round(Math.min((ctx.h - 2 * ctx.pad) * 16 / 9, (ctx.w - 2 * ctx.pad) * .52));
      px(sh, { width: sw, height: Math.round(sw * 9 / 16) }); sh.style.alignSelf = sh.style.webkitAlignSelf = 'center';
      vol = slider(q(e, '.yv'), function (v) { api.post('/youtube', { cmd: 'volume', value: v.toFixed(2) }); }, false, ctx);
    }
    function cmd(c) {
      if (c === 'playpause') { st.paused = !st.paused; paint(); }
      api.post('/youtube', { cmd: c }, function () { last = 0; setTimeout(fetch, 250); });
    }
    if (!ctx.edit) {
      each(e.querySelectorAll('[data-c]'), function (n) { tap(n, function () { cmd(n.getAttribute('data-c').split(' ')[0]); }); });
      tap(q(e, '.shot'), function () { api.post('/youtube', { cmd: 'show' }); deckToast('Showing the video on the Mac'); });
      var tabsEl = q(e, '.yt-tabs');
      if (tabsEl) tabsEl.addEventListener('click', function (ev) {
        var t = closest(ev.target, 'data-key', tabsEl); if (!t) return;
        api.post('/youtube', { cmd: 'select', key: t.getAttribute('data-key') }, function () { last = 0; fetch(); });
      });
    }
    function paint() {
      var none = st.status === 'none' || !st.status, needs = st.status === 'needs-js';
      q(e, '.ti').textContent = st.title || (none ? 'Nothing on YouTube' : 'YouTube');
      q(e, '.ar').textContent = needs ? (st.browser === 'safari' ? 'Safari: Develop › Allow JavaScript from Apple Events' : 'In the Chrome window playing it: View › Developer › Allow JavaScript from Apple Events')
        : none ? 'Open a video in Chrome or Safari on the Mac' : (st.channel || (st.browser === 'safari' ? 'Safari' : 'Chrome'));
      each(e.querySelectorAll('.mb.play'), function (n) { n.innerHTML = icon(G[st.paused === false ? 'pause' : 'play']); });
      var img = q(e, '.shot img'), ph = q(e, '.yt-ph');
      var src = st.frame ? api.url('/youtube/frame.jpg', 't=' + Date.now()) : st.id ? 'https://i.ytimg.com/vi/' + st.id + '/mqdefault.jpg' : '';
      if (src && img.getAttribute('data-src') !== (st.frame ? 'live' : src)) { img.src = src; img.setAttribute('data-src', st.frame ? 'live' : src); }
      else if (st.frame) img.src = src;
      img.style.display = src ? 'block' : 'none'; ph.style.display = src ? 'none' : 'block';
      tick();
      if (vol && !vol.dragging && st.vol !== undefined) vol.set(st.muted ? 0 : st.vol);
      var tabsEl = q(e, '.yt-tabs');
      if (tabsEl) tabsEl.innerHTML = (st.tabs || []).length > 1 ? st.tabs.slice(0, 4).map(function (t) {
        return '<span class="ytt' + (t.key === st.key ? ' on' : '') + '" data-key="' + esc(t.key) + '">' + esc(t.title) + '</span>';
      }).join('') : '';
    }
    function tick() {
      var pos = Math.min(st.d || 0, (st.t || 0) + (st.paused === false ? (Date.now() - at) / 1000 : 0));
      var p = q(e, '.prog i'); if (p) p.style.width = st.d ? pos / st.d * 100 + '%' : '0';
      var a = q(e, '.pos'); if (a) { a.textContent = mmss(pos); q(e, '.dur').textContent = mmss(st.d || 0); }
    }
    function fetch() {
      if (ctx.edit || Date.now() - last < 1800) return;
      last = Date.now();
      api.json('/youtube', s === 'm' || s === 'l' ? 'frame=1' : '', function (j) { if (j) { st = j; at = Date.now(); paint(); } });
    }
    paint();
    return { update: fetch, tick: tick };
  };

  // Claude: ask a question (voice or typed), take a note (Apple Notes), or open a Claude Code project.
  W.claude = function (e, s, ctx) {
    var act = function (a, g, label) { return '<div class="cact press" data-a="' + a + '"><span class="cic">' + icon(G[g]) + '</span>' + (label ? '<span class="cl">' + label + '</span>' : '') + '</div>'; };
    var orb = '<span class="corb">' + icon(G.claude) + '</span>';
    if (s === 'w') {
      e.innerHTML = '<div class="row grow">' + orb + '<div class="cask grow press" data-a="ask">Ask Claude…</div>' +
        act('talk', 'waveform') + act('note', 'note') + act('proj', 'folder') + '</div>';
    } else {
      e.innerHTML = '<div class="row chd">' + orb + '<b class="grow">Claude</b></div>' +
        '<div class="row cacts">' + act('ask', 'question', 'Ask') + act('note', 'note', 'Note') + act('new', 'plus', 'New chat') + '</div>' +
        (s === 'm' ? '' : '<h3 style="margin-top:.8em">Claude Code</h3><div class="cprj grow"></div>');
    }
    var list = q(e, '.cprj');
    function fillProjects() {
      if (!list) return;
      var n = rows(ctx, 2.1, s === 't' ? 9.5 : 8.5), ps = (PD.projects || []).slice(0, n);
      list.innerHTML = ps.length ? ps.map(function (p) {
        return '<div class="cpr row" data-p="' + esc(p.path) + '"><span class="cpi">' + icon(G.folder) + '</span><span class="grow ell">' + esc(p.name) + '</span>' + icon(G.next) + '</div>';
      }).join('') : '<div class="empty">' + (PD.projects ? 'No projects yet: use Claude Code in a folder once.' : 'Loading…') + '</div>';
    }
    if (!ctx.edit) {
      each(e.querySelectorAll('[data-a]'), function (n) {
        tap(n, function () {
          var a = n.getAttribute('data-a'), d = ctx.deck;
          if (a === 'ask' || a === 'talk') d.talk('ask');
          else if (a === 'note') d.talk('note');
          else if (a === 'new') api.post('/claude', { 'new': '1' }, function (st) { deckToast(st === 200 ? 'New Claude chat' : 'Could not reach the Mac'); });
          else if (a === 'proj') d.pickProject();
        });
      });
      if (list) list.addEventListener('click', function (ev) {
        var r = closest(ev.target, 'data-p', list); if (!r) return;
        var p = r.getAttribute('data-p');
        api.post('/project', { path: p }, function (st, t) { deckToast(st === 200 && /true/.test(t) ? 'Claude Code · ' + p.split('/').pop() : 'Could not open the project'); });
      });
    }
    if (list && !PD.projects) PD.loadProjects(fillProjects);
    fillProjects();
    return { update: function () {} };
  };

  // Notes: handwriting with Apple Pencil (pressure, palm rejection). Save sends black-on-white ink to the Mac,
  // which reads it with Vision and creates an Apple Notes note with the text and the drawing attached.
  PD.inkDrafts = {};   // unsaved handwriting per widget, survives re-renders
  W.ink = function (e, s, ctx) {
    var btn = function (cls, g) { return '<span class="nbtn press ' + cls + '">' + icon(G[g]) + '</span>'; };
    e.innerHTML = s === 'w'
      ? '<div class="row grow"><div class="npad grow"><canvas></canvas><span class="nhint">Write with Apple Pencil</span></div>' + btn('undo', 'undo') + btn('save on', 'check') + '</div>'
      : '<div class="row nhd"><h3 class="grow" style="margin:0">Notes</h3>' + btn('undo', 'undo') + btn('clr', 'trash') + btn('save on', 'check') + '</div>' +
        '<div class="npad grow"><canvas></canvas><span class="nhint">Write with Apple Pencil</span></div>';
    var c = q(e, 'canvas'), pad = q(e, '.npad'), hint = q(e, '.nhint'), g2 = c.getContext('2d');
    var dpr = root.devicePixelRatio || 1, strokes = PD.inkDrafts[ctx.key] || [], cur = null, penSeen = false, busy = false;
    function fit() {
      var w = pad.clientWidth, h = pad.clientHeight; if (!w || !h) return;
      c.style.width = w + 'px'; c.style.height = h + 'px';
      c.width = Math.round(w * dpr); c.height = Math.round(h * dpr);
      redraw();
    }
    function ink() { return root.getComputedStyle ? root.getComputedStyle(e).color : '#fff'; }
    function widthAt(p) { return 1.1 + 2.6 * (p === undefined ? .5 : p); }
    function seg(g, a, b, color, scale, ox, oy) {
      g.strokeStyle = color; g.lineCap = 'round'; g.lineJoin = 'round';
      g.lineWidth = widthAt((a[2] + b[2]) / 2) * scale;
      g.beginPath(); g.moveTo((a[0] - ox) * scale, (a[1] - oy) * scale); g.lineTo((b[0] - ox) * scale, (b[1] - oy) * scale); g.stroke();
    }
    function paint(g, color, scale, ox, oy) {
      each(strokes, function (st) {
        var p = st.pts;
        if (p.length === 1) { g.fillStyle = color; g.beginPath(); g.arc((p[0][0] - ox) * scale, (p[0][1] - oy) * scale, widthAt(p[0][2]) * scale / 2, 0, 7); g.fill(); }
        for (var i = 1; i < p.length; i++) seg(g, p[i - 1], p[i], color, scale, ox, oy);
      });
    }
    function redraw() {
      g2.setTransform(1, 0, 0, 1, 0, 0); g2.clearRect(0, 0, c.width, c.height);
      paint(g2, ink(), dpr, 0, 0);
      hint.style.display = strokes.length ? 'none' : '';
    }
    function point(x, y, p) { var r = c.getBoundingClientRect(); return [(x - r.left) * c.clientWidth / r.width, (y - r.top) * c.clientHeight / r.height, p]; }
    function start(x, y, p) { cur = { pts: [point(x, y, p)] }; strokes.push(cur); PD.inkDrafts[ctx.key] = strokes; hint.style.display = 'none'; redraw(); }
    function move(x, y, p) { if (!cur) return; var a = cur.pts[cur.pts.length - 1], b = point(x, y, p); cur.pts.push(b); seg(g2, a, b, ink(), dpr, 0, 0); }
    function end() { cur = null; }
    if (!ctx.edit) {
      // writing never reaches the deck (no page swipe, no long-press menu)
      each(['touchstart', 'touchmove', 'touchend'], function (t) { c.addEventListener(t, function (ev) { ev.stopPropagation(); if (t === 'touchmove' || root.PointerEvent) ev.preventDefault(); }); });
      if (root.PointerEvent) {
        c.addEventListener('pointerdown', function (ev) {
          if (ev.pointerType === 'pen') penSeen = true;
          if (penSeen && ev.pointerType === 'touch') return;   // palm rejection once the Pencil is in use
          ev.preventDefault(); ev.stopPropagation();
          try { c.setPointerCapture(ev.pointerId); } catch (x) {}
          start(ev.clientX, ev.clientY, ev.pointerType === 'pen' ? ev.pressure : .5);
        });
        c.addEventListener('pointermove', function (ev) {
          if (!cur) return;
          var list = ev.getCoalescedEvents ? ev.getCoalescedEvents() : [ev];
          each(list.length ? list : [ev], function (pe) { move(pe.clientX, pe.clientY, pe.pointerType === 'pen' ? pe.pressure : .5); });
        });
        c.addEventListener('pointerup', end); c.addEventListener('pointercancel', end);
      } else {   // iOS 9 (iPhone 4S): touch events, finger only
        c.addEventListener('touchstart', function (ev) { var t = ev.touches[0]; start(t.clientX, t.clientY, .5); });
        c.addEventListener('touchmove', function (ev) { var t = ev.touches[0]; move(t.clientX, t.clientY, .5); });
        c.addEventListener('touchend', end);
      }
      tap(q(e, '.undo'), function () { strokes.pop(); redraw(); });
      var clr = q(e, '.clr'); if (clr) tap(clr, function () { strokes.length = 0; redraw(); });
      tap(q(e, '.save'), function () { save(); });
    }
    function save() {
      if (busy) return;
      if (!strokes.length) { deckToast('Write something first'); return; }
      // crop to the ink, black on white at 2×: what Vision reads best
      var minX = 1e9, minY = 1e9, maxX = 0, maxY = 0;
      each(strokes, function (st) { each(st.pts, function (p) { minX = Math.min(minX, p[0]); minY = Math.min(minY, p[1]); maxX = Math.max(maxX, p[0]); maxY = Math.max(maxY, p[1]); }); });
      var m = 16, sc = 2, off = el('canvas');
      off.width = Math.round((maxX - minX + 2 * m) * sc); off.height = Math.round((maxY - minY + 2 * m) * sc);
      var og = off.getContext('2d'); og.fillStyle = '#fff'; og.fillRect(0, 0, off.width, off.height);
      paint(og, '#000', sc, minX - m, minY - m);
      var data = off.toDataURL('image/png').split(',')[1];
      busy = true; e.className += ' busy'; deckToast('Reading your handwriting…');
      api.post('/note/ink', { image: data }, function (st, t) {
        busy = false; e.className = e.className.replace(/ busy/g, '');
        var j = {}; try { j = JSON.parse(t); } catch (x) {}
        if (st !== 200 || !j.ok) { deckToast('Could not save: allow Redeck to control Notes on the Mac'); return; }
        strokes.length = 0; delete PD.inkDrafts[ctx.key]; redraw();
        var first = (j.text || '').split('\n')[0];
        deckToast(first ? 'Saved to Notes: “' + (first.length > 28 ? first.slice(0, 28) + '…' : first) + '”' : 'Saved to Notes (no text recognized)');
      });
    }
    setTimeout(fit, 0);
    return { update: function () { if (c.width !== Math.round(pad.clientWidth * dpr)) fit(); } };
  };

  // WhatsApp: recent chats (from WhatsApp for Mac's local database); tap one to read and reply.
  var WA_COLORS = ['#25D366', '#34B7F1', '#FF9230', '#DB34F2', '#FF375F', '#6D7CFF', '#00C3D0', '#FFB800'];
  function waAvatar(c) {
    var h = 0, n = c.name || '?'; for (var i = 0; i < n.length; i++) h = (h * 31 + n.charCodeAt(i)) % 997;
    var initials = n.replace(/[^\w\s]/g, '').split(/\s+/).filter(function (x) { return x; }).slice(0, 2).map(function (x) { return x.charAt(0).toUpperCase(); }).join('') || '?';
    return '<span class="wav" style="background:' + WA_COLORS[h % WA_COLORS.length] + '">' + (c.group ? icon(G.group) : esc(initials)) + '</span>';
  }
  function waTime(ms) {
    var d = new Date(ms), now = new Date();
    if (d.toDateString() === now.toDateString()) return hm(ms);
    var y = new Date(now.getTime() - 86400000);
    return d.toDateString() === y.toDateString() ? 'Yesterday' : d.getDate() + '/' + (d.getMonth() + 1);
  }
  function waRow(c, compact) {
    return '<div class="war row" data-chat="' + c.id + '">' + waAvatar(c) + '<div class="grow"><div class="row"><b class="grow ell">' + esc(c.name) + '</b><span class="wat' + (c.unread ? ' un' : '') + '">' + waTime(c.at) + '</span></div>' +
      (compact ? '' : '<div class="row"><span class="was grow ell">' + (c.fromMe ? '<i class="wme">You: </i>' : '') + esc(c.text) + '</span>' + (c.unread ? '<span class="wau">' + c.unread + '</span>' : '') + '</div>') + '</div></div>';
  }
  W.whatsapp = function (e, s, ctx) {
    var head = '<div class="row wah"><h3 class="grow" style="margin:0">WhatsApp</h3><span class="wa-unread"></span></div>';
    e.innerHTML = s === 'l' ? '<div class="row grow" style="-webkit-align-items:stretch;align-items:stretch"><div class="col walist-col">' + head + '<div class="walist grow"></div></div><div class="wapane grow"></div></div>'
      : (s === 's' || s === 'w' ? '' : head) + '<div class="walist grow' + (s === 'w' ? ' row' : '') + '"></div>';
    var list = q(e, '.walist'), pane = q(e, '.wapane'), last = 0, key = '', selected = null;
    var n = s === 's' ? 1 : s === 'w' ? 2 : rows(ctx, 2.75, 2.2);
    function paint(j) {
      var chats = (j.chats || []).slice(0, n);
      if (j.access === 'denied' || j.access === 'missing') {
        list.innerHTML = '<div class="empty">' + (j.access === 'missing' ? 'WhatsApp for Mac isn’t set up on this Mac.' : 'Allow Redeck to read WhatsApp: give it Full Disk Access on the Mac.') + '</div>';
        return;
      }
      var k = JSON.stringify(chats); if (k === key) return; key = k;
      list.innerHTML = chats.length ? chats.map(function (c) { return waRow(c, false); }).join('') : '<div class="empty">No chats yet</div>';
      var total = 0; each(j.chats || [], function (c) { total += c.unread; });
      var u = q(e, '.wa-unread'); if (u) u.textContent = total ? total + ' unread' : '';
      if (pane && !selected && chats[0]) { selected = chats[0].id; ctx.deck.waPane(pane, selected); }
    }
    function fetch() {
      if (ctx.edit) { if (!key) list.innerHTML = waRow({ name: 'Chat', text: 'Messages appear here', at: Date.now(), unread: 2, id: 0 }); key = 'x'; return; }
      if (Date.now() - last < 3500) return; last = Date.now();
      api.json('/whatsapp/chats', 'limit=' + Math.max(n, 8), function (j) { if (j) paint(j); });
    }
    if (!ctx.edit) list.addEventListener('click', function (ev) {
      var r = closest(ev.target, 'data-chat', list); if (!r) return;
      var id = +r.getAttribute('data-chat');
      if (pane) { selected = id; ctx.deck.waPane(pane, id); } else ctx.deck.waOpen(id);
    });
    fetch();
    return { update: fetch };
  };

  // Claude Code monitor: live sessions from ~/.claude/sessions. A session that starts waiting for you shows a banner.
  var CC_STATE = { busy: ['Working', 'busy'], waiting: ['Needs you', 'wait'], idle: ['Ready', 'idle'] };
  var ccSeen = null;   // pid → status, shared so several monitor tiles alert only once
  function ccInfo(c) {
    var st = CC_STATE[c.status] || [c.status || 'Unknown', 'idle'];
    return { label: st[0] + (c.status === 'waiting' && c.waitingFor ? ': ' + c.waitingFor : ''), cls: st[1] };
  }
  function ccMoney(v) { return v > 0 ? ' · $' + (v >= 10 ? v.toFixed(0) : v.toFixed(2)) : ''; }
  // "client / project" from a session's folder: its last two parts, without the home folder or a worktree suffix.
  function ccWhere(cwd) {
    if (/\/scratch-workspaces\//.test(cwd)) return 'No folder';
    var p = String(cwd || '').replace(/\/\.claude\/worktrees\/.*$/, '').replace(/^\/Users\/[^\/]+\/?/, '').split('/').filter(function (x) { return x; });
    return p.length ? p.slice(-2).join(' / ') : 'Home';
  }
  // One slider per app, through DeckTools on the Mac.
  W.mixer = function (e, s, ctx) {
    e.innerHTML = '<h3>Mixer</h3><div class="list grow mxl"></div>';
    var list = q(e, '.mxl'), rowsById = {}, key = '', last = 0, hold = 0;
    function act(id, action, value) {
      hold = Date.now();   // answers already on their way still carry the old level
      var b = { feature: 'mixer', action: action, id: id }; if (value !== undefined) b.value = value.toFixed(3);
      api.post('/tools', b, function (st, t) {
        var j = {}; try { j = JSON.parse(t); } catch (x) {}
        if (!j.ok) deckToast(j.error === 'not-running' ? 'Open DeckTools on the Mac' : 'The mixer did not take it');
        else if (action === 'mute') { hold = 0; paint(j); }
      });
    }
    function build(apps) {
      list.innerHTML = apps.map(function (a, i) {
        return '<div class="mxr row' + (a.locked ? ' off' : '') + '" data-i="' + i + '">' + (a.path ? '<img src="' + esc(PD.iconUrl(a.path)) + '" alt="">' : '<span class="nfb">' + icon(G.music) + '</span>') +
          '<div class="grow"><div class="row"><b class="ell grow">' + esc(a.name) + '</b><span class="num pc"></span></div>' + (a.locked ? '' : '<div class="sld h"><i></i></div>') + '</div>' +
          (a.locked ? '' : '<span class="ctl press mxm"></span>') + '</div>';
      }).join('');
      rowsById = {};
      each(list.querySelectorAll('.mxr'), function (r) {
        var a = apps[+r.getAttribute('data-i')], row = rowsById[a.id] = { el: r };
        if (a.locked) return;
        row.st = slider(q(r, '.sld'), function (v) { q(r, '.pc').textContent = Math.round(v * 100) + '%'; act(a.id, 'volume', v); }, false, ctx);
        if (!ctx.edit) tap(q(r, '.mxm'), function () { act(a.id, 'mute'); });
      });
    }
    function paint(j) {
      var m = j.state && j.state.mixer;
      if (!j.ok || !m) { key = ''; list.innerHTML = '<div class="empty">' + (j.ok ? 'Turn on the volume mixer in DeckTools' : 'Open DeckTools on the Mac') + '</div>'; return; }
      // Only what matters now: playing, already adjusted, or a music player. Most open apps hold a silent audio connection.
      var apps = (m.apps || []).filter(function (x) { return x.playing || Math.abs(x.volume - 1) > .005 || /^com\.(spotify\.client|apple\.Music)$/.test(x.id); }).sort(function (a, b) { return (b.playing ? 1 : 0) - (a.playing ? 1 : 0) || (a.name < b.name ? -1 : 1); });
      for (var id in rowsById) if (rowsById[id].st && rowsById[id].st.dragging) return;
      if (!apps.length) { key = ''; list.innerHTML = '<div class="empty">Play something on the Mac</div>'; return; }
      var k = JSON.stringify(apps.map(function (a) { return [a.id, a.name, a.locked, a.path]; }));
      if (k !== key) { key = k; build(apps); }
      each(apps, function (a) {
        var r = rowsById[a.id]; if (!r) return;
        q(r.el, '.pc').textContent = a.locked ? 'Set in the app' : a.volume < .005 ? 'Muted' : Math.round(a.volume * 100) + '%';
        if (r.st) { r.st.set(Math.min(1, a.volume)); var b = q(r.el, '.mxm'), off = a.volume < .005; b.className = 'ctl press mxm' + (off ? ' on' : ''); b.innerHTML = icon(off ? G.voldown : G.volup); }
        r.el.style.opacity = a.playing || a.locked ? '' : '.6';
      });
      if (m.needsPermission) deckToast('Allow System Audio Recording for DeckTools');
    }
    function fetch() {
      if (ctx.edit) { if (!key) paint({ ok: true, state: { mixer: { apps: [{ id: 'a', name: 'Spotify', volume: .7, playing: true }, { id: 'b', name: 'Browser', volume: .4, playing: true }] } } }); return; }
      if (Date.now() - last < 1800) return; last = Date.now();
      api.json('/tools', '', function (j) { if (j && Date.now() - hold > 1200) paint(j); });
    }
    fetch();
    return { update: fetch };
  };
  // One big volume slider that fills the tile.
  function level(key, glyph) { return function (e, s, ctx) {
    e.innerHTML = '<div class="sld h vbig"><i></i>' + icon(G[glyph]) + '<b class="num"></b></div>';
    var sl = q(e, '.sld'), pct = q(e, 'b');
    var st = slider(sl, function (v) { (PD.data.controls = PD.data.controls || {})[key] = v; control(key, v); }, false, ctx);
    var set = st.set; st.set = function (v) { set(v); pct.textContent = Math.round(v * 100) + '%'; pct.style.color = v > .8 ? '#1c1c1e' : ''; };
    return { update: function (d) {
      var v = (d.controls || {})[key];
      sl.className = 'sld h vbig' + (v === undefined && !ctx.edit ? ' off' : '');
      if (!st.dragging && v !== undefined) st.set(v);
    } };
  }; }
  W.volume = level('volume', 'volup');
  W.brightness = level('brightness', 'sun');
  // Claude plan limits, as Claude Code last fetched them.
  W.quota = function (e, s, ctx) {
    e.innerHTML = (s === 'm' ? '<h3>Claude Usage</h3>' : '') + '<div class="qt grow"></div>';
    var box = q(e, '.qt'), last = 0;
    function when(iso) {
      var ms = Date.parse(iso) - Date.now(); if (!(ms > 0)) return '';
      var h = Math.floor(ms / 3600000); return 'resets in ' + (h >= 24 ? Math.floor(h / 24) + 'd ' + h % 24 + 'h' : h ? h + 'h' : Math.ceil(ms / 60000) + 'm');
    }
    function paint(u) {
      var ls = (u && u.limits) || [];
      if (!ls.length) { box.innerHTML = '<div class="empty">No usage data yet</div>'; return; }
      var names = { weekly: 'Week', session: '5 hours', daily: 'Today' };
      box.innerHTML = ls.slice(0, s === 's' ? 1 : s === 'w' ? 2 : 3).map(function (l) {
        var p = Math.max(0, Math.min(100, Math.round(l.percent))), c = p >= 90 ? 'var(--red)' : p >= 70 ? 'var(--yellow)' : 'var(--accent)';
        return '<div class="qr"><div class="row"><b class="grow ell">' + esc((names[l.group] || l.group) + (l.model ? ' · ' + l.model : '')) + '</b><span class="num">' + p + '%</span></div>' +
          '<div class="qb"><i style="width:' + p + '%;background:' + c + '"></i></div></div>';
      }).join('') + '<div class="qn ell">' + esc(when(ls[0].resets)) + (u.at && s === 'm' ? ' · updated ' + ago(u.at) : '') + '</div>';
    }
    function fetch() {
      if (ctx.edit) { paint({ limits: [{ group: 'weekly', percent: 35, resets: new Date(Date.now() + 2e8).toISOString() }] }); return; }
      if (Date.now() - last < 15000) return; last = Date.now();
      api.json('/claudecode', '', function (j) { if (j) paint(j.usage); });
    }
    fetch();
    return { update: fetch };
  };
  W.claudecode = function (e, s, ctx) {
    var small = s === 's' || s === 'w', big = s === 'l' || s === 't' || s === 'x';
    e.innerHTML = (small ? '' : '<div class="row" style="-webkit-flex:none;flex:none"><h3 class="grow" style="margin:0">Claude Code</h3><span class="cc-sum"></span></div>') +
      '<div class="list grow cc-list"></div>';
    var list = q(e, '.cc-list'), sum = q(e, '.cc-sum'), last = 0, key = '';
    var n = s === 'w' ? 2 : s === 'x' ? 99 : rows(ctx, big ? 3.1 : 2.6, 2.2);   // Extra Large scrolls
    if (small) list.style.cssText = 'display:-webkit-flex;display:flex;-webkit-flex-direction:column;flex-direction:column;-webkit-justify-content:center;justify-content:center';
    function counts(all) {
      var c = { busy: 0, waiting: 0, idle: 0 };
      each(all, function (x) { if (c[x.status] !== undefined) c[x.status]++; else c.idle++; });
      return c;
    }
    function alert(all) {
      var now = {};
      each(all, function (x) {
        now[x.pid] = x.status;
        if (ccSeen && x.status === 'waiting' && ccSeen[x.pid] !== 'waiting') {
          if (PD.current && PD.current.restMode === 'clock') { PD.current.touched = Date.now(); PD.current.rest(null); }   // worth waking the clock for
          deckToast('Claude Code · ' + x.name + ' needs you');
          if (navigator.vibrate) navigator.vibrate([150, 80, 150]);
        } else if (ccSeen && x.status === 'idle' && ccSeen[x.pid] === 'busy') deckToast('Claude Code · ' + x.name + ' finished');
      });
      ccSeen = now;
    }
    function paint(j) {
      var all = j.sessions || [], k = JSON.stringify(all) + Math.floor(Date.now() / 30000);
      if (k === key) return; key = k;
      var c = counts(all);
      if (sum) sum.innerHTML = c.waiting ? '<b class="cc-t wait">' + c.waiting + ' waiting</b>' : c.busy ? '<b class="cc-t busy">' + c.busy + ' working</b>' : '';
      if (!all.length) { list.innerHTML = '<div class="empty">No Claude Code sessions running</div>'; return; }
      if (s === 's') {   // one glance: the most urgent state and how many
        var cls = c.waiting ? 'wait' : c.busy ? 'busy' : 'idle';
        var txt = c.waiting ? c.waiting + ' need' + (c.waiting > 1 ? '' : 's') + ' you' : c.busy ? c.busy + ' working' : 'All ready';
        list.innerHTML = '<div class="cc-big ' + cls + '"><i class="cc-dot ' + cls + '"></i>' + txt + '</div>' +
          '<div class="nb ell">' + esc(all[0].name) + ' · ' + all.length + ' session' + (all.length > 1 ? 's' : '') + '</div>';
        return;
      }
      list.innerHTML = all.slice(0, n).map(function (x) {
        var inf = ccInfo(x);
        return '<div class="cc-row row"><i class="cc-dot ' + inf.cls + '"></i><div class="grow" style="min-width:0">' +
          '<div class="row"><span class="nt ell grow">' + esc(x.name) + '</span><span class="na">' + (x.since ? ago(x.since) : '') + '</span></div>' +
          '<div class="nb ell"><b class="cc-t ' + inf.cls + '">' + esc(inf.label) + '</b> · <span class="cc-where">' + esc(ccWhere(x.cwd)) + '</span></div>' +
          (big && s !== 'x' && x.last ? '<div class="nb ell cc-last">' + esc(x.last) + '</div>' : '') + '</div></div>';
      }).join('') + (all.length > n && s !== 'w' ? '<div class="nb">+' + (all.length - n) + ' more</div>' : '');
    }
    function fetch() {
      if (ctx.edit) {
        if (!key) paint({ sessions: [
          { pid: 1, name: 'my-project', status: 'waiting', waitingFor: 'permission prompt', since: Date.now() - 60000, cost: 1.2, last: 'Can I run the tests?' },
          { pid: 2, name: 'website', status: 'busy', since: Date.now() - 300000, cost: 0.4, last: 'Updating the header…' },
          { pid: 3, name: 'notes', status: 'idle', since: Date.now() - 3600000, cost: 2.5, last: 'Done.' }] });
        return;
      }
      if (Date.now() - last < 2500) return; last = Date.now();
      api.json('/claudecode', '', function (j) { if (j) { alert(j.sessions || []); paint(j); } });
    }
    fetch();
    return { update: fetch };
  };

  PD.W = W;

  // ---------------------------------------------------------------- the deck
  // opts: { edit, onSelect(zone, index, item), selected: { zone, i } }
  function Deck(host, kind, opts) {
    this.host = host; this.kind = kind; this.p = PROFILES[kind]; this.opts = opts || {};
    this.page = 0; this.live = []; this.seen = null; this.banners = [];
    this.root = el('div', 'pd pd-' + kind);
    host.appendChild(this.root);
    var self = this;
    deckToast = function (m) { self.toast(m); };
  }
  PD.Deck = Deck;

  // ================================================================ iPhone skin (Liquid Glass)
  // The iPhone deck is full-bleed: a 390 pt tall stage, a 7 × 3 grid and one floating glass bar under it.
  // Rule: glass (backdrop-filter) only floats above the content: the tab bar, the slider lens while a finger is down,
  // the toast and the permission sheet. Tiles are a plain translucent fill. PW holds the widgets that look different
  // here; every other widget and size keeps the shared builder in W.
  var PW = {};
  var SHORT = { 'System Settings': 'Settings', 'zoom.us': 'Zoom', 'Talk to Claude': 'Talk', 'Visual Studio Code': 'VS Code' };
  function shortName(n) { return SHORT[n] || String(n || '').replace(/^(Microsoft|Google) (?=\S)/, ''); }
  // Filled status marks: the shape says it as well as the color
  var MARK = {
    wait: '<path fill="currentColor" fill-rule="evenodd" d="M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20zM10.700 6h2.600l-.4 8h-1.800zM12 15.500a1.500 1.500 0 1 1 0 3 1.500 1.500 0 0 1 0-3z"/>',
    busy: '<path fill="currentColor" fill-rule="evenodd" d="M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20zM7.300 10.500a1.500 1.500 0 1 1 0 3 1.500 1.500 0 0 1 0-3zm4.700 0a1.500 1.500 0 1 1 0 3 1.500 1.500 0 0 1 0-3zm4.700 0a1.500 1.500 0 1 1 0 3 1.500 1.500 0 0 1 0-3z"/>',
    idle: '<path fill="currentColor" fill-rule="evenodd" d="M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20zm5.200 7.700-6 6.600a1.200 1.200 0 0 1-1.700 0l-2.800-2.800 1.700-1.700 1.900 1.900 5.100-5.600z"/>'
  };
  MARK.ask = '<path fill="currentColor" fill-rule="evenodd" d="M12 2.500c-5.500 0-10 3.700-10 8.300 0 2.700 1.500 5 3.900 6.500-.1 1.300-.6 2.500-1.500 3.600 2 0 3.900-.8 5.300-2.100.7.1 1.500.2 2.300.2 5.500 0 10-3.700 10-8.300s-4.500-8.200-10-8.200zm0 3.300c1.900 0 3.200 1.100 3.200 2.700 0 1.200-.6 1.800-1.400 2.300-.7.500-.9.7-.9 1.300v.3h-1.800v-.5c0-1.200.5-1.800 1.400-2.400.6-.4.8-.6.8-1.100s-.5-.9-1.300-.9-1.400.4-1.500 1.200H8.700c.1-1.800 1.400-2.900 3.300-2.900zm0 7.500a1.100 1.100 0 1 1 0 2.200 1.100 1.100 0 0 1 0-2.200z"/>';
  MARK.done = MARK.idle;
  MARK.warn = '<path fill="currentColor" fill-rule="evenodd" d="M10.300 3.400 1.900 18a2 2 0 0 0 1.700 3h16.800a2 2 0 0 0 1.700-3L13.700 3.400a2 2 0 0 0-3.400 0zM10.900 8h2.200l-.3 6.500h-1.600zM12 16a1.300 1.300 0 1 1 0 2.600 1.300 1.300 0 0 1 0-2.600z"/>';
  // Tab glyphs are filled, as Apple asks of tab bars; only the outlined ones need a replacement
  var TABFILL = {
    calendar: '<path fill="currentColor" stroke="none" fill-rule="evenodd" d="M6 3a3 3 0 0 0-3 3v1.500h18V6a3 3 0 0 0-3-3h-1V2h-2v1H9V2H7v1zM3 9.500V18a3 3 0 0 0 3 3h12a3 3 0 0 0 3-3V9.500zM7 12h3v3H7z"/>',
    desktop: '<path fill="currentColor" stroke="none" d="M4.500 3A2.500 2.500 0 0 0 2 5.500v9A2.500 2.500 0 0 0 4.500 17H10v2H8a1 1 0 0 0 0 2h8a1 1 0 0 0 0-2h-2v-2h5.500a2.500 2.500 0 0 0 2.500-2.500v-9A2.500 2.500 0 0 0 19.500 3z"/>'
  };
  function mark2(k) { return '<span class="mk ' + k + '">' + icon(MARK[k]) + '</span>'; }

  // ---------- wallpaper: painted once per song from the artwork's two main colors, then just an image
  function hsl(h, s, l, a) { return 'hsla(' + Math.round(h) + ',' + Math.round(s * 100) + '%,' + Math.round(l * 1000) / 10 + '%,' + a + ')'; }
  var WALL_DEFAULT = [[188, .7], [10, .7]];
  // The chosen wallpapers, painted the same way. 'music' takes its colors from the cover of the song.
  var WALL_FIXED = { aurora: [[236, .62], [28, .62]], ocean: [[208, .7], [174, .62]], sunset: [[348, .6], [38, .7]], graphite: [[222, .09], [222, .09]] };
  function paintWall(c2, night, cover) {
    var A = c2[0], B = c2[1], c = document.createElement('canvas'), g = c.getContext('2d');
    c.width = 1688; c.height = 780; g.scale(2, 2);
    function lin(x, y, x2, y2, st) { var l = g.createLinearGradient(x, y, x2, y2); each(st, function (s) { l.addColorStop(s[0], s[1]); }); return l; }
    function shape(p, fill) {   // p: start point, then cubic curves; closed through the corners in `end`
      g.beginPath(); g.moveTo(p.m[0], p.m[1]);
      each(p.c, function (k) { g.bezierCurveTo(k[0], k[1], k[2], k[3], k[4], k[5]); });
      each(p.end, function (k) { g.lineTo(k[0], k[1]); });
      g.closePath(); g.fillStyle = fill; g.fill();
    }
    var top = { m: [470, -20], c: [[360, 80, 200, 60, 110, 160], [20, 260, 10, 290, -20, 300]], end: [[-20, -20]] },
      mid = { m: [-20, 420], c: [[120, 200, 330, 310, 470, 180], [610, 50, 760, -20, 870, 50]], end: [[870, 420]] },
      low = { m: [150, 420], c: [[320, 270, 480, 390, 640, 262], [800, 134, 800, 130, 870, 160]], end: [[870, 420]] },
      edge = { m: [430, 420], c: [[560, 340, 680, 400, 870, 270]], end: [[870, 420]] };
    var a = A[0], b = B[0], as = A[1], bs = B[1];
    // Like SwiftUI's backgroundExtensionEffect: the cover fills the middle and its mirror images run on to both edges.
    // Scaling it down to a few pixels and up again is the blur (Safari's canvas has no filter).
    function extend(alpha) {
      if (!cover) return;
      var t = document.createElement('canvas'), k = t.getContext('2d'), n = 9; t.width = t.height = n; k.drawImage(cover, 0, 0, n, n);
      g.save(); g.globalAlpha = alpha; g.imageSmoothingEnabled = true; g.imageSmoothingQuality = 'high';
      each([-1, 0, 1], function (x) { g.save(); g.translate(227 + x * 390 + (x ? 390 : 0), 0); g.scale(x ? -1 : 1, 1); g.drawImage(t, .5, .5, n - 1, n - 1, 0, 0, 390, 390); g.restore(); });
      g.restore();
    }
    if (night) {
      g.fillStyle = lin(0, 0, 844, 390, [[0, hsl(a, as * .8, .065, 1)], [.5, hsl(a, as * .5, .032, 1)], [1, hsl(b, bs * .3, .05, 1)]]); g.fillRect(0, 0, 844, 390); extend(.2);
      shape(top, lin(40, 20, 210, 200, [[0, hsl(a, as, .16, .15)], [1, hsl(a, as, .34, .5)]]));
      shape(mid, lin(330, 190, 470, 420, [[0, hsl(a, as, .29, .52)], [.55, hsl(a, as, .13, .5)], [1, hsl(a, as, .05, .2)]]));
      shape(low, lin(520, 250, 640, 420, [[0, hsl(b, bs, .5, .46)], [.45, hsl(b - 14, bs * .7, .25, .55)], [1, hsl(b - 24, bs * .4, .07, .7)]]));
      shape(edge, lin(650, 330, 700, 420, [[0, hsl(b + 8, bs, .66, .18)], [1, hsl(b - 14, bs * .6, .1, .6)]]));
    } else {
      g.fillStyle = lin(0, 0, 844, 390, [[0, hsl(a, as * .3, .77, 1)], [.5, hsl(a, as * .32, .71, 1)], [1, hsl(b, bs * .3, .74, 1)]]); g.fillRect(0, 0, 844, 390); extend(.3);
      shape(top, lin(60, 0, 200, 200, [[0, hsl(a, as * .5, .93, .75)], [1, hsl(a, as * .5, .93, 0)]]));
      shape(mid, lin(330, 190, 470, 420, [[0, hsl(a, as, .39, .5)], [1, hsl(a, as, .39, 0)]]));
      shape(low, lin(560, 200, 640, 420, [[0, hsl(b, bs, .7, .62)], [1, hsl(b, bs, .81, .1)]]));
    }
    // Whatever the cover, text must stay readable (4.5:1): measure the result and pull it under a brightness limit (night)
    // or over one (day). Yellow and white covers need this.
    var t = document.createElement('canvas'), k = t.getContext('2d'), peak = night ? 0 : 1, i; t.width = 40; t.height = 18; k.drawImage(c, 0, 0, 40, 18);
    var d = k.getImageData(0, 0, 40, 18).data;
    function li(v) { v /= 255; return v <= .04045 ? v / 12.92 : Math.pow((v + .055) / 1.055, 2.4); }
    for (i = 0; i < d.length; i += 4) { var y = .2126 * li(d[i]) + .7152 * li(d[i + 1]) + .0722 * li(d[i + 2]); peak = night ? Math.max(peak, y) : Math.min(peak, y); }
    if (night && peak > .062) { g.fillStyle = 'rgba(0,0,0,' + (1 - Math.pow(.062 / peak, 1 / 2.2)).toFixed(3) + ')'; g.fillRect(0, 0, 844, 390); }
    if (!night && peak < .46) { var p0 = Math.pow(peak, 1 / 2.2), p1 = Math.pow(.46, 1 / 2.2); g.fillStyle = 'rgba(255,255,255,' + ((p1 - p0) / (1 - p0)).toFixed(3) + ')'; g.fillRect(0, 0, 844, 390); }
    return c.toDataURL('image/jpeg', .88);
  }
  // Two colors: the hue that covers most of the cover, weighted by how colorful it is, and the strongest one far from it.
  function coverColors(img) {
    var n = 32, c = document.createElement('canvas'), g = c.getContext('2d'), bins = [], total = 0, i;
    c.width = c.height = n; g.drawImage(img, 0, 0, n, n);
    var d = g.getImageData(0, 0, n, n).data;
    for (i = 0; i < 24; i++) bins.push({ w: 0, s: 0, i: i });
    for (i = 0; i < d.length; i += 4) {
      var r = d[i] / 255, gr = d[i + 1] / 255, b = d[i + 2] / 255, mx = Math.max(r, gr, b), mn = Math.min(r, gr, b), k = mx - mn, l = (mx + mn) / 2;
      if (k < .08 || l < .06 || l > .96) continue;
      var h = mx === r ? ((gr - b) / k + 6) % 6 : mx === gr ? (b - r) / k + 2 : (r - gr) / k + 4, s = k / (1 - Math.abs(2 * l - 1) + .001);
      var bin = bins[Math.floor(h * 4) % 24]; bin.w += k; bin.s += Math.min(1, s) * k; total += k;
    }
    if (total < n * n * .02) return [[204, .42], [18, .46]];   // a black and white cover has no color to give: a quiet blue and copper instead of gray
    var top = bins.slice().sort(function (x, y) { return y.w - x.w; }), A = top[0];
    var B = find(top, function (t) { var q2 = Math.abs(t.i - A.i); q2 = Math.min(q2, 24 - q2); return q2 >= 4 && t.w > total * .05; });
    function out(x) { return [x.i * 15 + 7.5, Math.max(.35, Math.min(.64, x.s / x.w))]; }
    var a = out(A);
    return [a, B ? out(B) : [(a[0] + 32) % 360, a[1] * .8]];
  }
  Deck.prototype.wall = function (d) {
    var self = this, night = / night\b/.test(this.root.className), mu = (d && d.music) || {}, id = mu.id && mu.hasArt ? mu.id : '';
    function show(c2, cover) {
      var k = JSON.stringify(c2) + night + (cover ? self.coverId : ''); if (self.wallKey === k) return; self.wallKey = k;
      var st = self.root.style;
      st.setProperty('--wall', 'url(' + paintWall(c2, night, cover) + ')');
      st.setProperty('--wa', hsl(c2[0][0], c2[0][1], night ? .3 : .42, .36)); st.setProperty('--wb', hsl(c2[1][0], c2[1][1], night ? .55 : .68, .32));
      st.setProperty('--wl', hsl(c2[0][0], Math.max(.5, c2[0][1]), night ? .68 : .32, 1));
    }
    var fixed = WALL_FIXED[this.layout.wallpaper];
    if (fixed) { show(fixed); return; }
    if (!this.wallColors) { var was = null; try { was = JSON.parse(store('wall-colors')); } catch (e) {} this.wallColors = was || WALL_DEFAULT; }
    show(this.wallColors, this.cover);   // night and day differ
    if (!id || id === this.wallId || this.opts.edit) return;   // nothing playing: keep the last colors
    this.wallId = id;
    var img = new Image();
    img.onload = function () { if (self.wallId !== id) return; try { var c2 = coverColors(img); self.cover = img; self.coverId = id; self.wallColors = c2; store('wall-colors', JSON.stringify(c2)); if (!WALL_FIXED[self.layout.wallpaper]) show(c2, img); } catch (e) {} };
    img.src = api.url('/artwork', 'id=' + encodeURIComponent(id));
  };

  // ---------- Claude Code, shared by the bar and the session lists: one request for all of them
  var ccNow = { at: 0, data: null };
  function ccPoll(ctx) {
    if (ctx.edit) {
      ccNow.data = ccNow.data || { sessions: [
        { pid: 1, name: 'my-project', status: 'waiting', since: Date.now() - 60000, cwd: '/Users/me/Work/my-project' },
        { pid: 2, name: 'website', status: 'busy', since: Date.now() - 300000, cwd: '/Users/me/Work/website' },
        { pid: 3, name: 'notes', status: 'idle', since: Date.now() - 3600000, cwd: '/Users/me/Personal/notes' }], usage: { limits: [{ group: 'weekly', percent: 35, resets: new Date(Date.now() + 2e8).toISOString() }] } };
      return;
    }
    if (Date.now() - ccNow.at < 2500) return; ccNow.at = Date.now();
    api.json('/claudecode', '', function (j) {
      if (!j) return; ccNow.data = j;
      var now = {};
      each(j.sessions || [], function (x) {
        now[x.pid] = x.status;
        if (!ccSeen) return;
        if (x.status === 'waiting' && ccSeen[x.pid] !== 'waiting') {
          if (PD.current && PD.current.restMode === 'clock') PD.current.rest(null);
          if (PD.current) PD.current.touched = Date.now();
          deckToast(x.name + ' needs you');
        } else if (x.status === 'idle' && ccSeen[x.pid] === 'busy') deckToast(x.name + (x.question ? ' asks you' : ' finished'));
      });
      ccSeen = now;
      if (PD.current) PD.current.status();
    });
  }
  function ccCount() {
    var c = { waiting: 0, ask: 0, done: 0, busy: 0, idle: 0 };
    each((ccNow.data || {}).sessions || [], function (x) { c[ccKind(x)]++; });
    return c;
  }
  // waiting: in the middle of its work; ask: ended with a question; done: finished since you last opened it
  function ccKind(x) { return x.status === 'waiting' || x.status === 'busy' ? x.status : x.question ? 'ask' : x.finished ? 'done' : 'idle'; }
  // An overlong Hebrew line must lose its end, not its beginning.
  function dirOf(t) { var m = /[A-Za-z\u0590-\u05ff\u0600-\u06ff]/.exec(t || ''); return m && m[0] > '\u0500' ? ' dir="rtl"' : ''; }
  function ccMark(x) { var k = ccKind(x); return mark2(k === 'waiting' ? 'wait' : k); }
  function openSession(x, done) {
    if (!x.canOpen) { deckToast('This one runs in Terminal'); return; }
    api.post('/session', { 'do': 'open', pid: x.pid }, function (st, t) {
      var ok = st === 200 && /"ok":\s*true/.test(t); if (ok) { x.finished = 0; ccNow.at = 0; }
      deckToast(ok ? 'Opened on the Mac' : 'Could not open it on the Mac'); if (done) done(ok);
    });
  }
  function ccTap(deck, node, x) { tap(node, function () { if (x.question && x.question.ask) deck.question(x); else openSession(x); }); }
  // Right end of the bar: only what needs attention. Batteries show up here when one is low.
  // With nothing urgent it is the bar's accessory (tabViewBottomAccessory): the running timer or the song, from any page.
  Deck.prototype.status = function (d) {
    var e = this.statEl, self = this; if (!e) return; if (d) this.lastData = d; d = this.lastData || {};
    var c = ccCount(), low = find(batteryList(d), function (b) { return !b.charging && b.level <= 20; }), h = '', run = null, call = false, mu = d.music || {}, items = (this.device().pages[this.page] || {}).items || [];
    var fresh = find((ccNow.data || {}).sessions || [], function (x) { return ccKind(x) === 'done' && Date.now() + macTime.skew - x.finished < 6e5; });
    function shows(w) { return !!find(items, function (it) { return it.t === 'w' && it.w === w; }); }
    function go(w) { return function () { each(self.device().pages, function (pg, i) { if (find(pg.items, function (it) { return it.w === w && (it.s === 'x' || it.s === 'n'); })) self.goTo(i); }); }; }
    if (this.isLocked) h = '<span class="mk">' + icon('<g fill="none" stroke="#fff" stroke-width="2.2"><rect x="5" y="11" width="14" height="9" rx="2.5"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/></g>') + '</span>Mac locked';
    else if (!this.opts.edit && !d.mac) h = '<span class="mk warn">' + icon(MARK.warn) + '</span>Not connected';
    else if (timer.state && !this.tfEl && !shows('timer')) { h = '<span class="mk warn tm">' + icon(G.timer) + '</span><span class="num">' + mmss(timer.shown()) + '</span>'; run = function () { self.tfAway = false; self.timerScreen(true); }; }
    else if (c.waiting) { h = mark2('wait') + c.waiting + (c.waiting > 1 ? ' need you' : ' needs you'); run = go('claudecode'); }
    else if (c.ask) { h = mark2('ask') + c.ask + (c.ask > 1 ? ' questions' : ' question'); run = go('claudecode');
      if (c.ask === 1) { var one = find(ccNow.data.sessions, function (x) { return ccKind(x) === 'ask'; }); if (one.question.ask) run = function () { self.question(one); }; } }
    else if (this.tm && !this.tmEl) { call = true; h = '<span class="mk' + (this.tm.mic === false ? ' warn' : '') + '">' + icon(G[this.tm.mic === false ? 'micoff' : 'mic']) + '</span>' + (this.tm.app ? 'In a call' : 'In a meeting'); run = function () { self.tmAway = null; self.meeting(self.tm); self.status(); }; }
    else if (this.soon && !this.soon.door && !this.jnEl && !this.tm) { var sm = Math.ceil((this.soon.start - Date.now() - macTime.skew) / 6e4); h = '<span class="mk">' + icon(G.calendar) + '</span>' + (sm > 0 ? 'Meeting in ' + sm + ' min' : 'Meeting started'); run = function () { self.jnLater[self.soon.key] = 'open'; self.upcoming(PD.data); }; }
    else if (low) h = '<span class="mk warn">' + icon(MARK.warn) + '</span>' + esc(low.kind === 'phone' ? 'iPhone' : low.name || low.kind) + ' ' + low.level + '%';
    else if (fresh) { h = mark2('done') + '<span class="ell">' + esc(fresh.name) + '</span>'; run = function () { openSession(fresh, function () { self.status(); }); }; }
    else if (mu.title && !shows('music')) { h = '<span class="ell">' + esc(mu.title) + '</span><span class="mk pp">' + icon(G[mu.playing ? 'pause' : 'play']) + '</span>'; run = function () { mu.playing = !mu.playing; media('playpause'); self.status(); }; }
    else if (c.busy) { h = mark2('busy') + c.busy + ' working'; run = go('claudecode'); }
    this.statRun = run;
    e.className = e.className.replace(/ call\b/g, '') + (call ? ' call' : '');
    if (h !== this.statHtml) { this.statHtml = h; e.innerHTML = h; e.setAttribute('aria-label', e.textContent); }
  };

  // Like SwiftUI's .interactive(): glass swells under the finger, springs back and lights up where it is touched.
  function lively(node) {
    function at(e) { var b = node.getBoundingClientRect(), s = (PD.current && PD.current.scale) || 1, t = e.touches ? e.touches[0] : e; node.style.setProperty('--tx', (t.clientX - b.left) / s + 'px'); node.style.setProperty('--ty', (t.clientY - b.top) / s + 'px'); }
    function off() { node.className = node.className.replace(/ hold\b/g, ''); }
    node.className += ' lively';
    node.addEventListener('touchstart', function (e) { at(e); off(); node.className += ' hold'; });
    node.addEventListener('touchmove', at);
    each(['touchend', 'touchcancel'], function (t) { node.addEventListener(t, off); });
  }

  // ---------- one slider for volume, brightness and the mixer: the whole tile is the control
  function lensAt(deck, node, lens) {   // the glass edge shows a mirrored copy of the wallpaper behind it
    var s = deck.scale || 1, r = deck.root.getBoundingClientRect(), b = node.getBoundingClientRect();
    lens.style.backgroundPosition = -(b.left - r.left) / s + 'px ' + -(b.top - r.top) / s + 'px';
  }
  function tileSlider(sl, ctx, vertical, send) {
    var knob = el('div', 'gl knob ' + (vertical ? 'v' : 'h'), '<i class="lens"></i>'), pct = q(sl, 'b'), lens = q(knob, '.lens');
    sl.parentNode.insertBefore(knob, sl.nextSibling);
    var st = slider(sl, send, vertical, ctx), set = st.set;
    sl.setAttribute('role', 'slider'); sl.setAttribute('aria-valuemin', 0); sl.setAttribute('aria-valuemax', 100);
    st.set = function (v) {
      set(v); pct.textContent = Math.round(v * 100) + '%'; sl.setAttribute('aria-valuenow', Math.round(v * 100));
      if (!st.dragging) return;
      var w = sl.offsetWidth, h = sl.offsetHeight, x = vertical ? w / 2 : Math.max(29, Math.min(w - 29, w * v)), y = vertical ? h - Math.max(29, Math.min(h - 29, h * v)) : h / 2;
      knob.style.left = sl.offsetLeft + x + 'px'; knob.style.top = sl.offsetTop + y + 'px';
      lensAt(ctx.deck, knob, lens);
    };
    function act(on) { sl.className = sl.className.replace(/ act\b/g, '') + (on ? ' act' : ''); }
    if (!ctx.edit) {
      each(['touchstart', 'mousedown'], function (t) { sl.addEventListener(t, function () { act(true); }); });
      each(['touchend', 'touchcancel'], function (t) { sl.addEventListener(t, function () { st.dragging = false; act(false); }); });
      document.addEventListener('mouseup', function () { if (/ act\b/.test(sl.className)) act(false); });
    }
    return st;
  }
  function levelTile(key, g) {
    return function (e, s, ctx) {
      var v = ctx.h > ctx.w;
      e.innerHTML = '<div class="psl ' + (v ? 'v' : 'h') + '"><i></i><span class="pgi">' + icon(G[g]) + '</span><b class="num"></b></div>';
      q(e, '.psl').setAttribute('aria-label', key === 'volume' ? 'Mac volume' : 'Mac brightness');
      var sl = q(e, '.psl'), st = tileSlider(sl, ctx, v, function (x) { (PD.data.controls = PD.data.controls || {})[key] = x; control(key, x); });
      return { update: function (d) {
        var x = (d.controls || {})[key]; if (ctx.edit && x === undefined) x = .5;
        sl.style.opacity = x === undefined ? .4 : '';
        if (x === undefined) { q(sl, 'b').textContent = '–'; return; }
        if (!st.dragging) st.set(x);
      } };
    };
  }
  PW.volume = levelTile('volume', 'volup');
  PW.brightness = levelTile('brightness', 'sun');

  // ---------- mixer: one slider tile per app, three to five on the page; a tap on the icon mutes
  PW.mixer = function (e, s, ctx) {
    var byId = {}, key = '', last = 0, hold = 0;
    function say(t) { key = ''; byId = {}; e.innerHTML = '<div class="pcard empty2">' + esc(t) + '</div>'; }
    function act(id, action, value) {
      hold = Date.now();   // answers already on their way still carry the old level
      var b = { feature: 'mixer', action: action, id: id }; if (value !== undefined) b.value = value.toFixed(3);
      api.post('/tools', b, function (st, t) {
        var j = {}; try { j = JSON.parse(t); } catch (x) {}
        if (!j.ok) deckToast(j.error === 'not-running' ? 'Open DeckTools on the Mac' : 'The mixer did not take it');
        else if (action === 'mute') { hold = 0; paint(j); }
      });
    }
    function build(apps) {
      var n = Math.max(3, apps.length), h = (ctx.h - (n - 1) * ctx.deck.geo.gap) / n; byId = {};
      e.innerHTML = apps.map(function (a) {
        return '<div class="psl h nam' + (a.locked ? ' lock' : '') + '" aria-label="' + esc(shortName(a.name)) + ' volume" style="height:' + h.toFixed(1) + 'px"><i></i>' +
          '<span class="ai press">' + (a.path ? '<img src="' + esc(PD.iconUrl(a.path)) + '" alt="">' : icon(G.music)) + '</span><span class="nm ell">' + esc(shortName(a.name)) + '</span><b class="num"></b></div>';
      }).join('');
      each(e.querySelectorAll('.psl'), function (sl, i) {
        var a = apps[i], r = byId[a.id] = { el: sl };
        if (a.locked) return;
        r.st = tileSlider(sl, ctx, false, function (v) { act(a.id, 'volume', v); });
        if (!ctx.edit) onTap(q(sl, '.ai'), function () { act(a.id, 'mute'); });
      });
    }
    function paint(j) {
      var m = j.state && j.state.mixer;
      if (!j.ok || !m) { say(j.ok ? 'Turn on the volume mixer in DeckTools' : 'Open DeckTools on the Mac'); return; }
      // Only what matters now: playing, already adjusted, or a music player. Most open apps hold a silent audio connection.
      var apps = (m.apps || []).filter(function (x) { return x.playing || Math.abs(x.volume - 1) > .005 || /^com\.(spotify\.client|apple\.Music)$/.test(x.id); })
        .sort(function (a, b) { return (b.playing ? 1 : 0) - (a.playing ? 1 : 0) || (a.name < b.name ? -1 : 1); }).slice(0, 5);
      for (var id in byId) if (byId[id].st && byId[id].st.dragging) return;
      if (!apps.length) { say('Play something on the Mac'); return; }
      var k = JSON.stringify(apps.map(function (a) { return [a.id, a.name, a.locked, a.path]; }));
      if (k !== key) { build(apps); key = k; }
      each(apps, function (a) {
        var r = byId[a.id], off = a.volume < .005; if (!r) return;
        if (r.st) r.st.set(Math.min(1, a.volume));
        q(r.el, 'b').textContent = a.locked ? 'Set in the app' : off ? 'Muted' : Math.round(a.volume * 100) + '%';
        r.el.className = r.el.className.replace(/ (mu|quiet)\b/g, '') + (off ? ' mu' : '') + (a.playing || a.locked ? '' : ' quiet');
      });
      if (m.needsPermission) deckToast('Allow System Audio Recording for DeckTools');
    }
    function fetch() {
      if (ctx.edit) { if (!key) paint({ ok: true, state: { mixer: { apps: [{ id: 'a', name: 'Spotify', volume: .7, playing: true }, { id: 'b', name: 'Browser', volume: .4, playing: true }] } } }); return; }
      if (Date.now() - last < 1800) return; last = Date.now();
      api.json('/tools', '', function (j) { if (j && Date.now() - hold > 1200) paint(j); });
    }
    fetch();
    return { update: fetch };
  };

  // ---------- Claude Code: two lines on the main page, the full list on its own page (it runs on under the glass bar)
  PW['claudecode:b'] = PW['claudecode:w'] = function (e, s, ctx) {
    var key = '';
    function paint() {
      ccPoll(ctx);
      var all = (ccNow.data || {}).sessions, k = JSON.stringify(all || 0); if (k === key) return; key = k;
      if (!all || !all.length) { e.innerHTML = '<div class="empty">' + (all ? 'No Claude sessions running' : 'Loading sessions') + '</div>'; return; }
      e.innerHTML = '<div class="ss">' + all.slice(0, 2).map(function (x) {
        return '<div class="row press">' + ccMark(x) + '<span class="grow ell"' + dirOf(x.name) + '>' + esc(x.name) + '</span><em>' + { waiting: 'needs you', ask: 'asks you', done: 'finished', busy: 'working', idle: 'ready' }[ccKind(x)] + '</em></div>';
      }).join('') + '</div>';
      if (!ctx.edit) each(e.querySelectorAll('.row'), function (n, i) { ccTap(ctx.deck, n, all[i]); });
    }
    return { update: paint, tick: paint };
  };
  PW['claudecode:x'] = function (e, s, ctx) {
    e.innerHTML = '<div class="lst"><div class="hd"><b>Claude Code</b><span></span></div><div class="grp"></div></div>';
    var g = q(e, '.grp'), sum = q(e, '.hd span'), key = '';
    keepScroll(q(e, '.lst'));
    function paint() {
      ccPoll(ctx);
      var all = (ccNow.data || {}).sessions; if (!all) return;
      var k = JSON.stringify(all) + Math.floor(Date.now() / 30000); if (k === key) return; key = k;
      var c = ccCount(), t = [];
      if (c.waiting) t.push(c.waiting + (c.waiting > 1 ? ' need you' : ' needs you')); if (c.ask) t.push(c.ask + (c.ask > 1 ? ' questions' : ' question')); if (c.done) t.push(c.done + ' finished'); if (c.busy) t.push(c.busy + ' working');
      sum.textContent = t.join(', ') || (all.length ? 'All ready' : '');
      g.innerHTML = all.length ? all.map(function (x) {
        var kd = ccKind(x);
        return '<div class="rw press">' + ccMark(x) + '<div><b class="ell"' + dirOf(x.name) + '>' + esc(x.name) + '</b><i class="ell">' + esc(ccWhere(x.cwd)) + '</i></div><em' + (kd === 'waiting' || kd === 'ask' ? ' class="hot">' + (kd === 'ask' ? 'Asks you' : 'Needs you') : kd === 'done' ? ' class="fin">Finished ' + ago(x.finished) : '>' + (x.since ? ago(x.since) : '')) + '</em></div>';
      }).join('') : '<div class="rw"><div><b>No sessions running</b></div></div>';
      if (!ctx.edit) each(g.querySelectorAll('.rw'), function (n, i) { if (all[i]) ccTap(ctx.deck, n, all[i]); });
    }
    return { update: paint, tick: paint };
  };
  // The narrow list: beside the usage panel, so the state goes under the name.
  PW['claudecode:n'] = function (e, s, ctx) {
    e.innerHTML = '<div class="lst"><div class="hd"><b>Claude Code</b><span class="ell"></span></div><div class="grp"></div></div>';
    var g = q(e, '.grp'), sum = q(e, '.hd span'), key = '', list = q(e, '.lst');
    list.addEventListener('wheel', function (ev) { if (Math.abs(ev.deltaY) > Math.abs(ev.deltaX)) ev.stopPropagation(); });
    function paint() {
      ccPoll(ctx);
      var all = (ccNow.data || {}).sessions; if (!all) return;
      var k = JSON.stringify(all) + Math.floor(Date.now() / 30000); if (k === key) return; key = k;
      var c = ccCount(); sum.textContent = c.busy ? c.busy + ' working' : '';
      g.innerHTML = all.length ? all.map(function (x) {
        var kd = ccKind(x), t = x.since ? ago(x.since) : '', where = ccWhere(x.cwd).split(' / ').pop();
        return '<div class="rw press">' + ccMark(x) + '<div><b class="ell"' + dirOf(x.name) + '>' + esc(x.name) + '</b><i class="ell k-' + kd + '">' +
          (kd === 'waiting' ? 'Needs you' : kd === 'ask' ? 'Asks you' : kd === 'done' ? 'Finished ' + ago(x.finished) : kd === 'busy' ? 'Working ' + (t === 'now' ? '' : t) : esc(where) + (t ? ', ' + t : '')) + '</i></div></div>';
      }).join('') : '<div class="rw"><div><b>No sessions running</b></div></div>';
      if (!ctx.edit) each(g.querySelectorAll('.rw'), function (n, i) { if (all[i]) ccTap(ctx.deck, n, all[i]); });
    }
    return { update: paint, tick: paint };
  };

  // ---------- what the Claude work would have cost through the API. A finger on the bars reads one of them.
  function usd(v) { return '$' + (v >= 100 ? String(Math.round(v)).replace(/\B(?=(\d{3})+$)/g, ',') : v.toFixed(2)); }
  function many(n) { return n >= 1e9 ? (n / 1e9).toFixed(n >= 1e10 ? 0 : 1) + 'B' : n >= 1e6 ? (n / 1e6).toFixed(n >= 1e7 ? 0 : 1) + 'M' : n >= 1e3 ? Math.round(n / 1e3) + 'K' : String(n || 0); }
  var FAMILY = ['Opus', 'Fable', 'Sonnet', 'Haiku'];   // always in this order and color, whatever was used most
  function families(models) {
    var by = {};
    each(models || [], function (m) {
      var x = /^claude-([a-z]+)-(\d+)(?:-(\d{1,2}))?(?:-|$)/.exec(m.model), f = x ? x[1].charAt(0).toUpperCase() + x[1].slice(1) : 'Other';
      if (FAMILY.indexOf(f) < 0) f = 'Other';
      var b = by[f] = by[f] || { name: f, usd: 0, v: [] }; b.usd += m.usd; if (x && f !== 'Other') b.v.push(x[2] + (x[3] ? '.' + x[3] : ''));
    });
    return FAMILY.concat('Other').filter(function (f) { return by[f]; }).map(function (f) { return by[f]; });
  }
  var usageNow = { at: 0, data: null };
  function usagePoll(ctx, done) {
    if (ctx.edit && !usageNow.data) {
      var fake = function (n, sum) { var b = [], i; for (i = 0; i < n; i++) b.push(sum / n * (.4 + (i * 7 % 10) / 8)); return { usd: sum, tokens: sum * 2e6, cached: sum * 1.9e6, bars: b, models: [{ model: 'claude-opus-5-6', usd: sum * .7 }, { model: 'claude-sonnet-5-6', usd: sum * .3 }] }; };
      usageNow.data = { ready: true, day: fake(24, 12), week: fake(7, 90), month: fake(30, 320), days: [] };
    }
    if (ctx.edit) return;
    if (Date.now() - usageNow.at < (usageNow.data && usageNow.data.ready ? 30000 : 4000)) return; usageNow.at = Date.now();
    api.json('/usage', '', function (j) { if (j) { usageNow.data = j; done(); } });
  }
  W.usage = function (e, s, ctx) {
    function paint() { usagePoll(ctx, paint); var d = usageNow.data; e.innerHTML = '<div class="grow"><b class="num" style="font-size:2em">' + (d && d.ready ? usd(d.day.usd) : '–') + '</b><br><span class="s">Claude API value today</span></div>'; }
    return { update: paint };
  };
  PW.usage = function (e, s, ctx) {
    var P = { day: 'Today', week: '7 days', month: '30 days' }, k = store('usage-k') || 'day', key = '', pick = -1, away = null; if (!P[k]) k = 'day';
    e.innerHTML = '<div class="pcard us"><div class="ut">' + ['day', 'week', 'month'].map(function (x) { return '<span class="uq press" data-k="' + x + '">' + P[x] + '</span>'; }).join('') + '<span class="grow"></span><span class="uw"><small>Plan this week</small>' + gauge(40, 'coral') + '</span></div>' +
      '<div class="uh"><div class="grow"><b class="num big"></b><small class="uc"></small></div><div class="ur"><b class="num"></b><small>tokens</small></div><div class="ur"><b class="num"></b><small>from cache</small></div></div>' +
      '<div class="ub"></div><div class="ux num"><span></span><span></span></div><div class="um"></div><div class="ul"></div></div>';
    var bars = q(e, '.ub'), rs = e.querySelectorAll('.ur b');
    function label(i) {   // the name of a bar
      if (k === 'day') return ('0' + i).slice(-2) + ':00';
      var ds = (usageNow.data.days || []), t = ds[ds.length - (k === 'week' ? 7 : 30) + i]; if (!t) return '';
      var d = PD.macDate(t + 432e5); return DAYS[d.getDay()].slice(0, 3) + ' ' + d.getDate() + ' ' + MONTHS[d.getMonth()].slice(0, 3);
    }
    function paint() {
      usagePoll(ctx, paint);
      var u = usageNow.data, w = ((ccNow.data || {}).usage || {}).limits || [], l = find(w, function (x) { return x.group === 'weekly'; }) || w[0];
      if (l) { var pc = Math.round(l.percent); gaugeSet(q(e, '.gg'), pc, pc + '%'); q(e, '.gg').className = 'gg ' + (pc >= 90 ? 'red' : 'coral'); }
      each(e.querySelectorAll('.uq'), function (n) { n.className = 'uq press' + (n.getAttribute('data-k') === k ? ' on' : ''); });
      if (!u || !u.ready) { q(e, '.big').textContent = '…'; q(e, '.uc').textContent = 'Counting for the first time, about a minute'; return; }
      var d = u[k], n = d.bars.length, now = k === 'day' ? PD.macDate().getHours() : n - 1, kk = k + pick + JSON.stringify([d.usd, d.bars, now]); if (kk === key) return; key = kk;
      q(e, '.big').textContent = usd(pick < 0 ? d.usd : d.bars[pick]);
      q(e, '.uc').textContent = pick < 0 ? 'API value' + (k === 'day' ? ' today' : ', ' + P[k]) : label(pick);
      rs[0].textContent = many(d.tokens); rs[1].textContent = d.tokens ? Math.round(d.cached / d.tokens * 100) + '%' : '–';
      var top = Math.max.apply(null, d.bars.concat(.01));
      bars.className = 'ub b-' + k;
      bars.innerHTML = d.bars.map(function (v, i) { return '<span class="' + (i === (pick < 0 ? now : pick) ? 'on' : '') + (k === 'day' && i > now ? ' later' : '') + '"><i style="height:' + (v > 0 ? Math.max(4, v / top * 100).toFixed(1) : 0) + '%"></i></span>'; }).join('');
      var ax = e.querySelectorAll('.ux span'); ax[0].textContent = label(0); ax[1].textContent = k === 'day' ? label(23) : 'Today';
      var f = families(d.models).filter(function (x) { return x.usd >= .005; }), sum = d.usd || 1;
      q(e, '.um').innerHTML = f.map(function (x) { return '<i class="f-' + x.name + '" style="-webkit-flex-grow:' + (x.usd / sum) + ';flex-grow:' + (x.usd / sum) + '"></i>'; }).join('');
      q(e, '.ul').innerHTML = f.length ? f.map(function (x) { return '<div><b class="ell"><i class="f-' + x.name + '"></i>' + x.name + ' <small class="num">' + (x.v[0] || '') + (x.v.length > 1 ? ' +' + (x.v.length - 1) : '') + '</small></b><span class="num">' + usd(x.usd) + '</span></div>'; }).join('') : '<div><b>No Claude work yet</b></div>';
    }
    if (!ctx.edit) {
      each(e.querySelectorAll('.uq'), function (n) { tap(n, function () { k = n.getAttribute('data-k'); store('usage-k', k); pick = -1; paint(); }); });
      var at = function (ev) {
        ev.stopPropagation(); if (!usageNow.data || !usageNow.data.ready) return;
        var b = bars.getBoundingClientRect(), t = ev.touches ? ev.touches[0] : ev, n = usageNow.data[k].bars.length;
        pick = Math.max(0, Math.min(n - 1, Math.floor((t.clientX - b.left) / b.width * n))); if (k === 'day') pick = Math.min(pick, PD.macDate().getHours()); clearTimeout(away); paint();
      };
      bars.addEventListener('touchstart', at); bars.addEventListener('touchmove', function (ev) { ev.preventDefault(); at(ev); });
      bars.addEventListener('mousemove', at);
      each(['touchend', 'touchcancel', 'mouseleave'], function (t) { bars.addEventListener(t, function () { clearTimeout(away); away = setTimeout(function () { pick = -1; paint(); }, 2500); }); });
    }
    paint();
    return { update: paint };
  };

  // A list that scrolls by itself: vertical drags stay in the list, sideways ones still change the page.
  // Scrolling down shrinks the bar to the current page's button, scrolling up brings it back (tabBarMinimizeBehavior(.onScrollDown)).
  function keepScroll(n) {
    var was = 0;
    n.addEventListener('scroll', function () {
      var y = n.scrollTop, max = n.scrollHeight - n.clientHeight, d = PD.current;
      n.className = 'lst' + (y > 2 ? ' under' : '');
      if (!d || d.opts.edit || y > max - 2 && y > was) { was = y; return; }   // the rubber band at the end is not a scroll
      if (y <= 8) d.minimize(false); else if (y > was + 6) d.minimize(true); else if (y < was - 6) d.minimize(false); else return;
      was = y;
    });
    n.addEventListener('wheel', function (ev) { if (Math.abs(ev.deltaY) > Math.abs(ev.deltaX)) ev.stopPropagation(); });
  }
  Deck.prototype.minimize = function (on) { if (!!this.mini === on) return; this.mini = on; this.theme(); };

  function gauge(size, cls) {
    return '<span class="gg ' + (cls || '') + '" style="width:' + size + 'px;height:' + size + 'px"><svg viewBox="0 0 72 72"><circle class="bg" cx="36" cy="36" r="31"/><circle class="fg" cx="36" cy="36" r="31" stroke-dasharray="194.800" stroke-dashoffset="194.800"/></svg><b class="num"></b></span>';
  }
  function gaugeSet(g, pct, text) { q(g, '.fg').setAttribute('stroke-dashoffset', (194.8 * (1 - Math.max(0, Math.min(100, pct)) / 100)).toFixed(1)); if (text !== undefined) q(g, 'b').textContent = text; }

  PW['quota:s'] = function (e, s, ctx) {
    e.innerHTML = '<div class="side2">' + gauge(62, 'coral') + '<div class="grow"><b class="h ell">This week</b><span class="s ell"></span></div></div>';
    function paint() {
      ccPoll(ctx);
      var u = ((ccNow.data || {}).usage || {}).limits || [], l = find(u, function (x) { return x.group === 'weekly'; }) || u[0], g = q(e, '.gg');
      if (!l) { gaugeSet(g, 0, '–'); q(e, '.s').textContent = 'No data yet'; return; }
      var p = Math.round(l.percent), ms = Date.parse(l.resets) - Date.now(), h = Math.floor(ms / 3600000);
      gaugeSet(g, p, p + '%'); g.className = 'gg ' + (p >= 90 ? 'red' : 'coral');
      q(e, '.h').textContent = { weekly: 'This week', session: '5 hours', daily: 'Today' }[l.group] || l.group;
      q(e, '.s').textContent = p >= 90 ? 'Almost used up' : ms > 0 ? 'Resets ' + (h >= 24 ? DAYS[PD.macDate(Date.parse(l.resets)).getDay()].slice(0, 3) : h >= 1 ? 'in ' + h + ' h' : 'soon') : '';
    }
    return { update: paint };
  };

  function joinMeeting(ev, done) {
    api.post('/join', { key: ev.key }, function (s, t) {
      var ok = s === 200 && /"ok":\s*true/.test(t); deckToast(ok ? 'Opening ' + ev.join + ' on the Mac' : 'Could not open the meeting'); if (done) done(ok);
    });
  }
  // ---------- calendar: how long until the next meeting, then the rest of today and tomorrow
  PW['calendar:x'] = function (e, s, ctx) {
    e.innerHTML = '<div class="pcard hero"></div><div class="lst"></div>';
    var hero = q(e, '.hero'), list = q(e, '.lst'), key = '';
    hero.style.height = ctx.deck.geo.ch + 'px'; list.style.top = ctx.deck.geo.ch + ctx.deck.geo.gap + 'px'; keepScroll(list);
    function line(ev) { return '<div class="rw ev"><span class="cb" style="background:' + esc(ev.color) + '"></span><div><b class="ell">' + esc(ev.title) + '</b><i class="ell num">' + esc(hm(ev.start)) + ' – ' + esc(hm(ev.end)) + '</i></div></div>'; }
    function group(name, evs, all) {
      if (!evs.length && !all.length) return '';
      return (name || all.length ? '<div class="hd"><b>' + (name || 'Today') + '</b><span class="ell">' + (all.length ? esc(all.map(function (x) { return x.title; }).join(', ')) : '') + '</span></div>' : '') +
        (evs.length ? '<div class="grp">' + evs.map(line).join('') + '</div>' : '');
    }
    function paint(d) {
      var a = d.agenda || {}; if (ctx.edit && !a.status) a = { status: 'ok', events: [{ title: 'Design review', start: Date.now() + 28 * 6e4, end: Date.now() + 73 * 6e4, color: '#0091FF' }] };
      if (a.status === 'denied') { hero.innerHTML = '<div class="grow"><b class="t">Calendar is off</b><span class="s">Allow Redeck in Privacy &amp; Security</span></div>'; return; }
      if (a.status !== 'ok') return;
      var now = Date.now() + macTime.skew, day = PD.macDate().toDateString(), k = JSON.stringify(a.events) + Math.floor(now / 60000) + day; if (k === key) return; key = k;
      var t = [], ta = [], m = [], ma = [], next = null;
      each(a.events || [], function (ev) {
        var today = PD.macDate(Math.max(ev.start, now)).toDateString() === day;
        if (ev.allDay) (today ? ta : ma).push(ev);
        else if (ev.end <= now) return;
        else if (!next && !ev.away) next = ev;
        else (today ? t : m).push(ev);
      });
      if (next) {
        var live = next.start <= now, min = Math.max(1, Math.ceil(((live ? next.end : next.start) - now) / 60000)), h = Math.round(min / 60), other = PD.macDate(next.start).toDateString() !== day;
        hero.innerHTML = '<div class="cd"><b class="num">' + (min < 90 ? min : h) + '</b><span>' + (min < 90 ? 'min' : 'hours') + (live ? ' left' : '') + '</span></div><div class="grow"><b class="t ell">' + esc(next.title) + '</b><span class="s ell num">' +
          (live ? 'Now, until ' + esc(hm(next.end)) : (other ? 'Tomorrow, ' : '') + esc(hm(next.start)) + ' – ' + esc(hm(next.end))) + '</span></div>' + (next.join ? '<span class="jb press">Join</span>' : '');
        var jb = q(hero, '.jb'); if (jb && !ctx.edit) { lively(jb); tap(jb, function () { joinMeeting(next); }); }
      } else hero.innerHTML = '<div class="grow"><b class="t">Nothing scheduled</b><span class="s">Today and tomorrow are free</span></div>';
      hero.className = 'pcard hero' + (next && next.start <= now ? ' live' : '');
      list.innerHTML = group('', t, ta) + group('Tomorrow', m, ma);
    }
    return { update: paint, tick: function () { paint(PD.data); } };
  };

  // ---------- focus timer: the tile opens the full screen timer
  PW['timer:s'] = function (e, s, ctx) {
    e.innerHTML = '<div class="side2 press">' + gauge(62, 'orange') + '<div class="grow"><b class="num tl"></b><span class="s">Focus timer</span></div></div>';
    var g = q(e, '.gg'), was = '';
    function tick() {
      var left = timer.shown(), g2 = timer.state === 'paused' ? 'pause' : 'timer';
      q(e, '.tl').textContent = timer.state ? mmss(left) : 'Timer'; gaugeSet(g, timer.state ? left / timer.total * 100 : 0);
      q(e, '.s').textContent = { running: 'Running', paused: 'Paused', done: 'Time is up' }[timer.state] || 'Focus';
      if (g2 !== was) { was = g2; q(g, 'b').innerHTML = icon(G[g2]); }
    }
    if (!ctx.edit) tap(q(e, '.side2'), function () { ctx.deck.tfAway = false; ctx.deck.timerScreen(true); });
    return { tick: tick, update: tick };
  };

  // ---------- internet: the last result stays on screen, with its age
  PW['internet:g'] = PW['internet:l'] = function (e, s, ctx) {
    e.innerHTML = '<canvas class="sp"></canvas><div class="np2"><span class="h">Download</span><div class="big num"><b>–</b><small>Mbps</small></div><span class="s num"></span></div><span class="cap2 press">Test</span>';
    if (!ctx.edit) { lively(q(e, '.cap2')); onTap(q(e, '.cap2'), function () { PD.runAction('speedtest'); }); }
    return { update: function (d) {
      var sp = d.speed || {}, old = null; try { old = JSON.parse(store('speed-last')); } catch (x) {}
      if (!sp.running && sp.down !== undefined && (!old || old.down !== sp.down || old.up !== sp.up)) { old = { down: sp.down, up: sp.up, ping: sp.ping, at: Date.now() }; store('speed-last', JSON.stringify(old)); }
      var r = sp.running && sp.down !== undefined ? sp : old;
      q(e, '.big b').textContent = r ? fmt(r.down) : 'No result yet'; q(e, '.big').className = 'big num' + (r ? '' : ' none');
      q(e, '.np2 .s').textContent = sp.running ? 'Testing, about 20 seconds' : r ? (r.up !== undefined ? fmt(r.up) + ' up, ' : '') + (r.ping !== undefined ? Math.round(r.ping) + ' ms, ' : '') + (ago(r.at) === 'now' ? 'just now' : ago(r.at) + ' ago') : 'Tap Test to measure';
      q(e, '.cap2').style.opacity = sp.running ? .4 : '';
      drawSpark(q(e, 'canvas'), (d.net || {}).history, getComputedStyle(ctx.deck.root).getPropertyValue('--wl') || '#64d2ff');
    } };
  };

  // ---------- Mac: neutral until something is wrong; then red, with a word
  PW['mac:c'] = function (e) {
    var names = { cpu: 'CPU', mem: 'Memory', disk: 'Disk' }, bad = { cpu: 'CPU busy', mem: 'Memory full', disk: 'Low disk' }, lim = { cpu: 95, mem: 95, disk: 92 };
    e.innerHTML = '<b class="h">Mac</b><div class="tri">' + ['cpu', 'mem', 'disk'].map(function (k) { return '<div data-k="' + k + '">' + gauge(80) + '<span class="s"></span></div>'; }).join('') + '</div>';
    return { update: function (d) {
      var p = (d.controls || {}).perf || {};
      each(e.querySelectorAll('[data-k]'), function (n) {
        var k = n.getAttribute('data-k'), v = p[k] === undefined ? null : Math.round(p[k]), hot = v !== null && v >= lim[k];
        gaugeSet(q(n, '.gg'), v || 0, v === null ? '–' : v + '%'); q(n, '.gg').className = 'gg' + (hot ? ' red' : '');
        q(n, '.s').textContent = hot ? bad[k] : names[k]; q(n, '.s').className = 's' + (hot ? ' hot' : '');
      });
    } };
  };
  PW['batteries:b'] = PW['batteries:s'] = function (e, s) {
    return { update: function (d) {
      var seen = 0, l = batteryList(d).filter(function (b) { return b.kind !== 'phone' || !seen++; }).slice(0, s === 's' ? 2 : 3);
      e.innerHTML = l.length ? '<div class="bats' + (l.length > 2 ? ' three' : '') + '">' + l.map(function (b) {
        return '<div class="row"><span class="bi ' + (levelClass(b) || 'ok') + '">' + icon(BICON[b.kind] || BICON.keyboard) + '</span><div><b class="num">' + b.level + '%</b><span class="s ell">' + esc(b.kind === 'phone' ? 'iPhone' : b.kind === 'case' ? 'Case' : b.kind === 'headphones' ? 'Headphones' : b.name || b.kind) + '</span></div></div>';
      }).join('') + '</div>' : '<div class="empty">No devices reporting</div>';
    } };
  };
  PW['music:l'] = function (e, s, ctx) {
    var inst = W.music(e, s, ctx), up = inst.update;
    each([['prev', 'Previous'], ['play', 'Play or pause'], ['next', 'Next']], function (b) { var n = q(e, '.mb.' + b[0]); n.setAttribute('role', 'button'); n.setAttribute('aria-label', b[1]); });
    inst.update = function (d) { up(d); if ((d.music || {}).title) q(e, '.ar').textContent = d.music.artist || ''; };
    return inst;
  };

  // ---------- Mac controls as named tiles, one or two cells wide
  var CT = {
    focus: ['Focus', 'On or off'], dark: ['Dark Mode'], awake: ['Keep Awake'], micmute: ['Microphone'], leftright: ['Split View'], fill: ['Full Screen'],
    screenshot: ['Screenshot'], sleep: ['Sleep Display', 'The Mac stays on'], rest: ['Screen Off', 'This iPhone'], audioout: ['Sound Output', 'Tap to switch'], inputs: ['Monitor Input', 'Tap to switch'], speedtest: ['Speed Test'], playpause: ['Play'], prev: ['Previous'], next: ['Next']
  };
  function controlTile(it, box, ac) {
    var wide = PD.sizeOf(it)[0] > 1, c = CT[it.a] || [ac.label], node = el('div', 'key ct' + (wide ? ' wd' : '') + (ac.alert ? ' alert' : ''));
    node.innerHTML = icon(G[ac.g]) + '<span class="cn"><b>' + esc(c[0]) + '</b>' + (wide ? '<i class="ell">' + esc(c[1] || '') + '</i>' : '') + '</span>';
    px(node, { left: box.left, top: box.top, width: box.width, height: box.height });
    node.setAttribute('role', 'button'); node.setAttribute('aria-label', c[0]);
    return node;
  }
  function controlState(node, it, on, d) {
    if (PD.ACTIONS[it.a].state) node.setAttribute('aria-pressed', on);
    var i = q(node, '.cn i'), t = null;
    if (it.a === 'micmute') { t = on ? 'Muted' : 'On'; var g = icon(G[on ? 'micoff' : 'mic']); if (node.gl !== on) { node.gl = on; node.replaceChild(el('div', '', g).firstChild, node.firstChild); } if (!i) q(node, '.cn b').textContent = on ? 'Mic muted' : 'Mic on'; }
    else if (it.a === 'awake') t = on ? 'On' : 'Off';
    else if (it.a === 'audioout' && ((PD.data.controls || {}).output || PD.outName)) t = outName((PD.data.controls || {}).output || PD.outName);
    if (i && t !== null) i.textContent = t;
  }

  // ---------- the glass bar
  Deck.prototype.bar = function (hdr, tabs) {
    var self = this, n = this.device().pages.length, w = 50 * (n - 1) + 108 + 8, b = el('div', 'gl pbar', '<i class="lens"></i><span class="pill"></span>');
    var other = this.opts.edit ? null : PD.other, left = (this.W - w - (other ? 82 : 0)) / 2;   // the bar and the button for the other computer sit in the middle together
    b.appendChild(tabs); px(b, { width: w, left: left });
    q(b, '.lens').style.backgroundPosition = -left + 'px ' + -(this.H - 64) + 'px';
    hdr.appendChild(b); this.barEl = b;
    this.root.style.setProperty('--ww', this.W + 'px'); this.root.style.setProperty('--bx', left + 10 - this.geo.pad + 'px');
    if (other) {
      var o = el('div', 'gl pother' + (other.dot ? ' dot' : ''), '<i class="lens"></i>' + icon(other.icon) + '<span>' + esc(other.name) + '</span>');
      px(o, { left: left + w + 10 }); q(o, '.lens').style.backgroundPosition = -(left + w + 10) + 'px ' + -(this.H - 64) + 'px';
      o.setAttribute('role', 'button'); o.setAttribute('aria-label', 'Show ' + other.name); lively(o); tap(o, function () { other.run(); }); hdr.appendChild(o);
    }
    if (this.opts.edit) return;
    function at(e) {   // slide a finger along the bar to change pages
      var x = (e.touches[0].clientX - b.getBoundingClientRect().left) / (self.scale || 1), p = self.page, i = x - 4 < p * 50 ? Math.floor((x - 4) / 50) : x - 4 < p * 50 + 108 ? p : Math.floor((x - 62) / 50);
      b.style.setProperty('--tx', x + 'px');
      return Math.max(0, Math.min(n - 1, i));
    }
    b.addEventListener('touchstart', function (e) { if (self.mini) { e.stopPropagation(); e.preventDefault(); self.minimize(false); return; } at(e); b.className = 'gl pbar hold'; }, true);
    b.addEventListener('touchmove', function (e) { e.preventDefault(); if (!/ hold/.test(b.className)) return; var i = at(e); if (i !== self.page) self.goTo(i); });
    each(['touchend', 'touchcancel'], function (t) { b.addEventListener(t, function () { b.className = 'gl pbar'; }); });
  };

  // ---------- dimmed: after half a minute without a touch the deck goes still (it does not get darker), and the bar shrinks to one button
  var DIM_AFTER = (+(/dim=(\d+)/.exec(location.search) || [])[1] || 30) * 1000;
  Deck.prototype.dim = function (on) {
    if (this.kind !== 'phone' || !!this.dimmed === on) return;
    this.dimmed = on; this.theme();
    this.root.style.marginLeft = this.root.style.marginTop = '';
  };
  Deck.prototype.dimTick = function () {
    if (this.kind !== 'phone' || this.opts.edit) return;
    var busy = this.apEl || this.restMode || this.sleepEl || this.arranging || this.dragging || this.talkEl || this.waEl || this.menuEl || this.galEl;
    this.dim(!busy && Date.now() - (this.touched || Date.now()) > DIM_AFTER);
    if (this.dimmed) {   // one point of travel a minute, so no edge stays on the same OLED pixels
      var m = Math.floor(Date.now() / 60000) % 8, x = [0, 1, 2, 2, 2, 1, 0, 0][m] - 1, y = [0, 0, 0, 1, 2, 2, 2, 1][m] - 1;
      this.root.style.marginLeft = x + 'px'; this.root.style.marginTop = y + 'px';
    }
  };
  // A request that can destroy work gets no highlighted button. This only changes the look; it never answers.
  var RISKY = [
    [/\bgit\s+push\b[^\n]*(\s-f\b|--force|--mirror|--delete)/, 'Rewrites or deletes a remote branch'], [/\bgit\s+(reset\s+--hard|clean\s+-\w*f|branch\s+-D)/, 'Throws away local work'],
    [/\brm\s+-\w*[rf]/, 'Deletes files for good'], [/\bsudo\b/, 'Runs as administrator'], [/\bdrop\s+(table|database|schema)\b|\btruncate\s+table\b/i, 'Deletes database data'],
    [/\b(terraform|tofu)\s+(destroy|apply)\b|\bkubectl\s+delete\b/, 'Changes live infrastructure'], [/\bdd\s+if=|\bmkfs|\bdiskutil\s+erase/, 'Writes to a disk directly'], [/curl[^\n|]*\|\s*(ba|z)?sh\b/, 'Runs a script from the internet']
  ];
  function riskOf(t) { var r = find(RISKY, function (x) { return x[0].test(t); }); return r ? r[1] : ''; }

  Deck.prototype.device = function () { return this.layout.devices[this.kind]; };

  // While the Mac is locked the deck has one page: the music and its volume. The full layout waits in openLayout.
  function lockLayout(layout, kind) {
    var L = {}, at = kind === 'tablet' ? [[2, 1], [2, 3]] : kind === 'phone' ? [[1, 0], [1, 2]] : [[0, 0], [0, 2]], k;
    for (k in layout) L[k] = layout[k];
    L.devices = {}; for (k in layout.devices) L.devices[k] = layout.devices[k];
    L.devices[kind] = { density: 'comfortable', labels: true, dock: { on: false, items: [] }, pages: [{ id: 'locked', name: 'Music', icon: 'music', shortcut: '',
      items: [{ t: 'w', w: 'music', s: 'l', pos: at[0] }, { t: 'w', w: 'volume', s: 'w', pos: at[1] }] }] };
    return L;
  }

  Deck.prototype.setLayout = function (layout, W, H) {
    if (this.isLocked) { this.openLayout = layout; layout = lockLayout(layout, this.kind); }
    this.layout = layout;
    if (W) { this.W = W; this.H = H; }
    var dev = this.device();
    if (this.page >= dev.pages.length) this.page = Math.max(0, dev.pages.length - 1);
    this.render();
  };

  Deck.prototype.resize = function (W, H) { this.W = W; this.H = H; if (this.layout) this.render(); };

  Deck.prototype.theme = function () {
    var L = this.layout, t = L.theme || 'auto';
    var night = t === 'night' || (t === 'auto' && (PD.data.dark === undefined ? true : PD.data.dark));
    var cls = 'pd pd-' + this.kind + (night ? ' night' : ' day') + ' wp-' + (L.wallpaper === 'music' ? 'graphite' : L.wallpaper || 'aurora') +
      (this.p.fx && PD.modern ? ' fx' : '') + (L.glass === false ? ' noglass' : '') +
      (this.device().labels === false ? ' nolabels' : '') + (this.opts.edit ? ' edit' : '') + (this.arranging ? ' jiggle' : '') + (this.dimmed ? ' dimmed' : '') + (this.isLocked ? ' locked' : '') + (this.mini ? ' mini' : '') + (this.apEl && this.kind === 'phone' ? ' asking' : '');
    if (this.root.className !== cls) this.root.className = cls;
    if (this.kind === 'phone') this.wall(PD.data);
    var ac = /^#[0-9a-f]{6}$/i.test(L.accent) ? L.accent : '', st = this.root.style; st.setProperty('--accent', ac || '#0091FF');
    if (this.kind === 'phone') {   // what is on, sliders and the open page take the accent; without one they stay white
      var c = ac && [1, 3, 5].map(function (i) { return parseInt(ac.substr(i, 2), 16); }), v = ac ? { '--on': ac, '--on-label': c[0] * .299 + c[1] * .587 + c[2] * .114 > 140 ? '#0a0d10' : '#fff', '--fil': 'rgba(' + c + ',.62)', '--sel': 'rgba(' + c + ',.5)', '--pg': ac } : {};
      each(['--on', '--on-label', '--fil', '--sel', '--pg'], function (k) { if (v[k]) st.setProperty(k, v[k]); else st.removeProperty(k); });
    }
  };

  Deck.prototype.geometry = function (i) {
    var p = this.p, dev = this.device(), W = this.W, H = this.H;
    var grid = PD.gridOf(this.kind, dev, dev.pages[i]), cols = grid[0], rows = grid[1];
    var dockH = dev.dock && dev.dock.on ? p.dockH : 0;
    var top = p.header, bottom = H - p.foot - dockH, pad = this.side === undefined ? p.pad : this.side;
    var cw = (W - 2 * pad - (cols - 1) * p.gap) / cols, ch = (bottom - top - (rows - 1) * p.gap) / rows;
    // 1em = Body for this page, kept inside the device's range (iOS Body is 17 pt, 14 pt at its smallest setting).
    var fs = Math.max(p.body[0], Math.min(p.body[1], Math.round(Math.min(cw * 1.05, ch) / 6.1)));
    // Concentric corners: tiles take 13 % of a 2×2 widget's short side, like iOS home-screen widgets.
    var r = Math.round(Math.min(2 * cw + p.gap, 2 * ch + p.gap) * .13);
    if (this.kind === 'phone') r = 31;   // the screen's 47 pt corner minus the 16 pt margin
    // Icons stay at Home Screen size on the usual grids; a page with fewer cells is there to have bigger ones.
    var usual = p.grid.comfortable, icon = cols < usual[0] || rows < usual[1] ? p.icon * 2 : p.icon;
    return { icon: icon, cols: cols, rows: rows, cw: cw, ch: ch, top: top, areaH: bottom - top, dockH: dockH, fs: fs, pad: pad, gap: p.gap, r: r };
  };

  Deck.prototype.render = function () {
    var gal = this.galEl, gb = gal && q(gal, '.gb'), at = gb ? gb.scrollTop : 0;
    var sheet = this.gridEl;
    if (this.menuEl) this.closeMenu();   // it points at an item that is drawn anew
    this.draw();
    if (gal) { this.root.appendChild(gal); gb.scrollTop = at; }   // the Add list stays open when the keyboard comes or goes
    if (this.waEl) { this.root.appendChild(this.waScrim); this.root.appendChild(this.waEl); }
    if (sheet) this.root.appendChild(sheet);
    if (this.inEl) this.root.appendChild(this.inEl);
    if (this.talkEl) { this.root.appendChild(this.talkScrim); this.root.appendChild(this.talkEl); }   // drawing empties the page: keep an open sheet
  };
  Deck.prototype.draw = function () {
    var self = this, p = this.p, dev = this.device(), r = this.root, g = this.geo = this.geometry(this.page);
    this.theme();
    px(r, { width: this.W, height: this.H });
    r.style.fontSize = p.font + 'px';
    this.live = [];
    r.innerHTML = '<div class="wall"></div><div class="blobs"><i></i><i></i><i></i></div>';

    // header: clock · ticker or tabs · connection
    var phone = this.kind === 'phone';   // the iPhone has its bar at the bottom
    var hdr = el('div', 'hdr'); px(hdr, phone ? { top: this.H - p.foot, height: p.foot } : { height: p.header });
    hdr.innerHTML = '<div class="hclock"><span class="htime num"></span><span class="hampm"></span><span class="hdate"></span></div>' +
      '<div class="ticker"><span class="in"></span></div><div class="hright"><span class="link"></span><span class="mac">Mac</span></div>';
    px(q(hdr, '.hclock'), { left: g.pad + 2 }); px(q(hdr, '.hright'), { right: g.pad + 2 });
    this.statEl = this.statHtml = null;
    if (phone) { this.statEl = el('div', 'pstat'); px(this.statEl, { right: g.pad }); hdr.appendChild(this.statEl); if (!this.opts.edit) { lively(this.statEl); tap(this.statEl, function () { if (self.statRun) self.statRun(); }); } }
    var tk = q(hdr, '.ticker');
    if (p.tabs) {
      // Narrow screens with many pages: inactive tabs collapse to their icon.
      var tabs = el('div', 'tabs' + (this.kind === 'phone' && dev.pages.length > 3 && !find(dev.pages, function (pg) { return !PD.iconName(pg.icon); }) ? ' compact' : ''));
      each(dev.pages, function (pg, i) {
        var t = el('div', i === self.page ? 'on' : '', (PD.iconName(pg.icon) ? '<i>' + (phone && TABFILL[pg.icon] ? icon(TABFILL[pg.icon]) : PD.iconSvg(pg.icon)) + '</i>' : '') + esc(pg.name));
        tap(t, function () { if (!self.opts.edit) self.goTo(i); else if (self.opts.onPage) self.opts.onPage(i); });
        if (phone) { t.setAttribute('role', 'tab'); t.setAttribute('aria-label', pg.name); }
        tabs.appendChild(t);
      });
      if (phone) this.bar(hdr, tabs); else hdr.appendChild(tabs);
      tk.style.position = 'static'; tk.style.display = 'inline-block'; tk.style.verticalAlign = 'middle'; tk.style.marginTop = '0'; tk.style.maxWidth = Math.round(this.W * .2) + 'px';
      q(hdr, '.hright').insertBefore(tk, q(hdr, '.link'));
    } else {
      px(tk, { left: this.W / 2 - 100, width: 200, top: 7 });
      if (p.dotsInHeader) q(hdr, '.hright').style.top = '14px';   // same line as the battery ticker
    }
    // Edit mode (jiggle): "+" opens the gallery, Done leaves edit mode
    var abar = el('div', 'abar', '<div class="aplus">+</div><div class="agrid" role="button" aria-label="Grid size">' + icon(G_GRID) + '</div><div class="adone">Done</div>');
    px(q(abar, '.aplus'), { left: g.pad }); px(q(abar, '.agrid'), { left: g.pad + (phone ? 52 : 38) }); px(q(abar, '.adone'), { right: g.pad });
    hdr.appendChild(abar);
    tap(q(abar, '.aplus'), function () { self.openGallery(); });
    tap(q(abar, '.agrid'), function () { self.openGrid(); });
    tap(q(abar, '.adone'), function () { self.arrange(false); });
    r.appendChild(hdr);
    this.hdr = hdr;

    // pages
    // The pager clips horizontally (pages slide), so give it room above and below the grid: shadows and
    // glass then fade out under the header and dock instead of ending in a hard line.
    var bleed = this.bleed = Math.round(Math.min(g.top, 32));
    var pager = el('div', 'pager'); px(pager, { top: g.top - bleed, height: phone ? this.H : g.areaH + bleed * 2 });   // iPhone lists run on under the bar
    var track = el('div', 'track'); px(track, { width: this.W * dev.pages.length });
    pager.appendChild(track); r.appendChild(pager);
    this.pager = pager; this.track = track;
    this.pages = [];
    this.overflow = [];
    this.geos = [];
    each(dev.pages, function (pg, i) {
      var g = self.geo = self.geos[i] = self.geometry(i);
      var pe = el('div', 'page'); if (g.ch < 72) pe.setAttribute('data-tight', ''); px(pe, { left: i * self.W + (self.isLocked && phone ? (g.cw + g.gap) / 2 : 0), width: self.W, top: bleed, height: g.areaH }); pe.style.fontSize = g.fs + 'px';
      pe.style.setProperty('--r', g.r + 'px');
      track.appendChild(pe);
      var placed = PD.pack(pg.items, g.cols, g.rows), live = [];
      self.renderPage = i;
      each(placed, function (pl) {
        if (pl.overflow) { if (i === self.page) self.overflow.push(pl.i); return; }
        var box = { left: g.pad + pl.c * (g.cw + g.gap), top: pl.r * (g.ch + g.gap), width: pl.w * g.cw + (pl.w - 1) * g.gap, height: pl.h * g.ch + (pl.h - 1) * g.gap };
        var node = self.item(pl.item, box, live, 'page', pl.i);
        if (node) pe.appendChild(node);
      });
      if (self.opts.edit) each(placed.free, function (rc) {
        var s = el('div', 'slot'); s.setAttribute('data-slot', rc[0] + ',' + rc[1]);
        px(s, { left: g.pad + rc[1] * (g.cw + g.gap) + 3, top: rc[0] * (g.ch + g.gap) + 3, width: g.cw - 6, height: g.ch - 6 });
        pe.appendChild(s);
      });
      self.pages.push({ el: pe, live: live });
    });
    this.geo = this.geos[this.page] || g;

    // footer dots (+ page name on the 4S, which has no tab bar)
    var dots = el('div', 'dots');
    if (p.dotsInHeader) px(dots, { top: p.header - 13, height: 8 });
    else px(dots, { bottom: g.dockH + (p.foot - 7) / 2, height: 10 });
    each(dev.pages, function (pg, i) { var d = el('i', i === self.page ? 'on' : ''); dots.appendChild(d); });

    if (dev.pages.length < 2 && p.tabs) dots.style.display = 'none';
    r.appendChild(dots); this.dots = dots;

    // dock (iPad)
    this.dockLive = [];
    if (g.dockH) {
      var dock = el('div', 'dock'); px(dock, { bottom: 14 });
      var iconPx = Math.round(g.dockH - 34);
      each(dev.dock.items || [], function (it, i) {
        var node = self.item(it, { width: iconPx, height: iconPx }, self.dockLive, 'dock', i, true);
        if (node) dock.appendChild(node);
      });
      if (!(dev.dock.items || []).length) dock.innerHTML = '<span class="muted" style="padding:0 1em;line-height:' + iconPx + 'px">Add apps to the dock in the Command Center</span>';
      r.appendChild(dock);
    }

    this.pageName = el('div', 'pagename'); px(this.pageName, { top: p.header + 6 }); r.appendChild(this.pageName);
    this.bannerEl = el('div', 'banner'); px(this.bannerEl, { top: 8 }); r.appendChild(this.bannerEl);
    tap(this.bannerEl, function () { var b = self.bannerItem; if (b && b.path) launch(b.path, b.app); self.hideBanner(); });
    this.toastEl = el('div', 'toast'); if (phone) this.toastEl.style.bottom = '76px'; else px(this.toastEl, { top: p.header + 4 }); r.appendChild(this.toastEl);
    var rot = el('div', 'rotate', '↻<br>Turn to landscape'); r.appendChild(rot); this.rotateEl = rot;
    if (this.sleepEl) { r.appendChild(this.sleepEl); this.drawSleep(); }   // redrawn while the Mac sleeps
    if (this.restEl) r.appendChild(this.restEl);
    if (this.tmEl) r.appendChild(this.tmEl);
    if (this.jnEl) r.appendChild(this.jnEl);

    this.place(false);
    if (!this.opts.edit) this.swipe();
    else this.bindEdit();
    if (this.arranging) this.decorate();
    this.update(PD.data, true);
  };

  // One grid item: an app key, Claude key, action key or widget. box: px rect inside the page.
  Deck.prototype.item = function (it, box, live, zone, index, inDock) {
    var self = this, g = this.geo, edit = this.opts.edit, node;
    if (it.t === 'w') {
      var phone = this.kind === 'phone', def = PD.WIDGETS[it.w], build = (phone && (PW[it.w + ':' + it.s] || PW[it.w])) || W[it.w];
      if (phone && PW[it.w + ':x'] && it.s === 'x') box.height += this.p.foot;   // the list goes on under the glass bar
      if (!def || !build) return null;
      node = el('div', 'tile w-' + it.w + ' s-' + it.s);
      px(node, box);
      var inner = el('div', 'tin w-' + it.w + ' s-' + it.s);   // clips content; the tile keeps its shadow
      node.appendChild(inner);
      // Apple's widget margins: 16 pt, or 11 pt where space is tight. Inner corners stay concentric (r − pad).
      var pad = Math.max(11, Math.min(16, Math.round(Math.min(box.width, box.height) * .1)));
      node.style.setProperty('--pad', pad + 'px');
      node.style.setProperty('--r-in', Math.max(5, g.r - pad) + 'px');
      var inst;
      try { inst = build(inner, it.s, { w: box.width, h: box.height, pad: pad, fs: g.fs, edit: edit, deck: this, item: it, key: this.kind + ':' + (zone === 'dock' ? 'dock' : this.renderPage) + ':' + index }); }
      catch (err) {
        inner.innerHTML = '<div class="empty">' + esc(def.label) + ' couldn’t load</div>'; inst = { update: function () {} };
        if (root.onerror) root.onerror('widget ' + it.w + ': ' + (err && err.message), 'deck.js', 0, 0);
      }
      inst.widget = it.w;
      live.push(inst);
      if (edit) node.className += ' widget-inert';
      else this.bindItem(node, zone, index, it, null, null);
    } else {
      var labelH = this.device().labels === false || inDock ? 0 : 17;
      // cap = the visible squircle (macOS icon margins are cropped away), sized like iOS home-screen icons
      var size = inDock ? box.width : Math.round(Math.min((box.width + g.gap) * .8, (box.height + g.gap - labelH) * .85, box.height - labelH, g.icon));
      var capTop = inDock ? 0 : Math.max(0, (box.height - size - labelH) / 2);
      node = el('div', 'key');
      if (!inDock) px(node, { left: box.left, top: box.top, width: box.width, height: box.height });
      var cap = el('div', 'cap'); px(cap, { width: size, height: size, marginTop: capTop });
      if (this.kind === 'phone' && it.t === 'action' && !inDock) {
        var ca = PD.ACTIONS[it.a]; if (!ca) return null;
        node = controlTile(it, box, ca); node.title = ca.label; node.setAttribute('data-path', '');
        var go = function () { PD.runAction(it.a); setTimeout(function () { self.update(PD.data); }, 0); };
        if (!edit) this.bindItem(node, zone, index, it, go, null);
        live.push({ key: node, item: it, update: function (d) { self.keyState(node, it, d); } });
        return this.mark(node, zone, index);
      }
      if (it.t === 'action') cap.style.borderRadius = Math.round(size * .2237) + 'px';
      node.appendChild(cap);
      var lbl = el('div', 'lbl'); node.appendChild(lbl);
      var path = null, label = '', run = null, hold = null;
      if (it.t === 'app') {
        var a = PD.appByPath(it.path) || (it.name && PD.appByName(it.name));
        path = a ? a.path : it.path; label = a ? a.name : it.name || 'App';
        cap.innerHTML = '<img src="' + esc(PD.iconUrl(path, size > 80)) + '" alt="">'; cap.className += ' mac';
        run = function () { launch(path, label); };
      } else if (it.t === 'claude') {
        // Talk to Claude: tap to speak (the device's own mic) and start or continue a Claude conversation on the Mac
        var c = PD.appByName('Claude'); path = c ? c.path : null; label = 'Talk to Claude';
        cap.innerHTML = c ? '<img src="' + esc(PD.iconUrl(c.path)) + '" alt="">' : '<div class="claude-fb">' + icon(G.claude) + '</div>';
        if (c) cap.className += ' mac';
        cap.innerHTML += '<span class="talk-dot">' + icon(G.waveform) + '</span>';
        run = function () { self.talk(); };
        hold = function () { api.post('/claude', { 'new': '1' }, function (s) { self.toast(s === 200 ? 'New Claude chat' : 'Could not reach the Mac'); }); };
      } else if (it.t === 'project') {
        // Claude Code in a project folder (opens Terminal there with `claude` running)
        node.className += ' proj';
        label = it.name || 'Project';
        cap.innerHTML = '<div class="pj">' + icon(G.folder) + '<span>' + icon(G.code) + '</span></div>';
        run = function () { api.post('/project', { path: it.path }, function (s, t) { self.toast(s === 200 && /true/.test(t) ? 'Claude Code · ' + label : 'Could not open ' + label); }); };
      } else if (it.t === 'action') {
        var ac = PD.ACTIONS[it.a]; if (!ac) return null;
        node.className += ' act' + (ac.alert ? ' alert' : '');
        cap.innerHTML = icon(G[ac.g]); label = ac.label;
        run = function () { PD.runAction(it.a); setTimeout(function () { self.update(PD.data); }, 0); };
      } else return null;
      lbl.textContent = this.kind === 'phone' ? shortName(label) : label;
      node.setAttribute('data-path', path || '');
      node.title = label;
      if (!edit) this.bindItem(node, zone, index, it, run, hold);
      live.push({ key: node, item: it, update: function (d) { self.keyState(node, it, d); } });
    }
    return this.mark(node, zone, index);
  };
  Deck.prototype.mark = function (node, zone, index) {
    node.setAttribute('data-i', index); node.setAttribute('data-zone', zone);
    if (this.opts.edit) {
      node.setAttribute('draggable', 'true');
      var sel = this.opts.selected;
      if (sel && sel.zone === zone && sel.i === index) node.className += ' sel';
    }
    return node;
  };

  Deck.prototype.keyState = function (node, it, d) {
    var notes = d.notes || {}, badges = notes.badges || {}, path = node.getAttribute('data-path');
    var label = path && badges[path];
    var b = q(node, '.badge');
    if (label) { if (!b) { b = el('span', 'badge'); q(node, '.cap').appendChild(b); } b.textContent = label === '•' || label === '' ? '' : label; }
    else if (b) b.parentNode.removeChild(b);
    if (it.t === 'action') {
      var ac = PD.ACTIONS[it.a], on = false;
      if (ac.state) on = !!ac.state(d.controls || {});
      if (it.a === 'cam') on = PD.media.cam;
      if (it.a === 'mic') on = PD.media.mic;
      var cls = node.className.replace(/ on\b/g, '') + (on ? ' on' : '');
      if (cls !== node.className) node.className = cls;
      if (this.kind === 'phone' && q(node, '.cn')) controlState(node, it, on, d);
    }
  };

  // ---------------------------------------------------------------- paging
  Deck.prototype.place = function (animate) {
    var t = this.track, x = -this.page * this.W;
    t.className = 'track' + (animate === false ? ' drag' : '');
    t.style.webkitTransform = t.style.transform = 'translate3d(' + x + 'px,0,0)';
    var dev = this.device(), self = this;
    each(this.pages || [], function (pg, i) { pg.el.className = 'page' + (Math.abs(i - self.page) > 1 ? ' far' : ''); });
    each(this.dots.querySelectorAll('i'), function (d, i) { d.className = i === self.page ? 'on' : ''; });
    var nm = q(this.dots, 'span'); if (nm) nm.textContent = dev.pages[this.page] ? dev.pages[this.page].name : '';
    var tabs = q(this.hdr, '.tabs');
    if (tabs) each(tabs.children, function (c, i) { c.className = i === self.page ? 'on' : ''; if (self.kind === 'phone') c.setAttribute('aria-selected', i === self.page); });
    if (this.kind === 'phone' && this.barEl) this.barEl.style.setProperty('--px', this.page * 50 + 'px');
  };

  Deck.prototype.goTo = function (i, fromSwipe) {
    var dev = this.device(), self = this;
    i = Math.max(0, Math.min(dev.pages.length - 1, i));
    var changed = i !== this.page;
    this.page = i;
    if (this.geos && this.geos[i]) this.geo = this.geos[i];
    if (changed) this.closeGrid();
    if (this.kind === 'phone') { this.minimize(false); this.status(); }
    this.place(true);
    if (!changed) return;
    store('page-' + this.kind, String(i));
    this.update(PD.data, true);
    if (this.arranging) this.decorate();
    if (!this.p.tabs || (fromSwipe && this.kind !== 'phone')) {
      this.pageName.innerHTML = PD.iconSvg(dev.pages[i].icon) + esc(dev.pages[i].name);
      this.pageName.className = 'pagename on';
      clearTimeout(this.pnT); this.pnT = setTimeout(function () { self.pageName.className = 'pagename'; }, 900);
    }
    // A page can switch the Mac's Focus (or run any shortcut) when it opens. Wait for the swipe to settle.
    clearTimeout(this.scT);
    var sc = dev.pages[i].shortcut;
    if (sc && !this.opts.edit) this.scT = setTimeout(function () {
      api.post('/shortcut', { name: sc }, function (s) { self.toast(s === 200 ? 'Ran “' + sc + '”' : 'Shortcut “' + sc + '” failed'); });
    }, 900);
    if (this.opts.onPage) this.opts.onPage(i);
  };

  Deck.prototype.swipe = function () {
    var self = this, pager = this.pager, sx = 0, sy = 0, st = 0, dx = 0, mode = null;
    var lp = null, onItem = false;
    pager.addEventListener('touchstart', function (e) {
      if (e.touches.length !== 1) return;
      sx = e.touches[0].clientX; sy = e.touches[0].clientY; st = Date.now(); dx = 0; mode = null;
      onItem = !!closest(e.target, 'data-zone', pager);
      clearTimeout(lp);
      if (!onItem && !self.arranging) lp = setTimeout(function () { self.arrange(true); if (navigator.vibrate) navigator.vibrate(10); }, 600);
    });
    pager.addEventListener('touchmove', function (e) {
      if (self.dragging) return;
      var x = e.touches[0].clientX - sx, y = e.touches[0].clientY - sy;
      if (Math.abs(x) + Math.abs(y) > 10) clearTimeout(lp);
      if (!mode) { if (Math.abs(x) < 8 && Math.abs(y) < 8) return; mode = Math.abs(x) > Math.abs(y) ? 'h' : 'v'; }
      if (mode !== 'h') return;
      e.preventDefault();
      var scale = self.scale || 1; dx = x / scale;
      var n = self.device().pages.length;
      if ((self.page === 0 && dx > 0) || (self.page === n - 1 && dx < 0)) dx = dx / 3;   // rubber band at the ends
      self.track.className = 'track drag';
      self.track.style.webkitTransform = self.track.style.transform = 'translate3d(' + (-self.page * self.W + dx) + 'px,0,0)';
    }, false);
    pager.addEventListener('touchend', function () {
      clearTimeout(lp);
      if (self.dragging) return;
      if (!mode && !onItem && self.arranging && Date.now() - st < 400) { self.arrange(false); return; }
      if (mode !== 'h') return;
      var fast = Date.now() - st < 300 && Math.abs(dx) > 30;
      if (dx < -self.W * .18 || (fast && dx < 0)) self.goTo(self.page + 1, true);
      else if (dx > self.W * .18 || (fast && dx > 0)) self.goTo(self.page - 1, true);
      else self.place(true);
      mode = null;
    });
    // Mac trackpad / mouse wheel (Command Center window, desktop Safari)
    var wheelT = 0;
    pager.addEventListener('wheel', function (e) {
      if (Math.abs(e.deltaX) < Math.abs(e.deltaY) || Math.abs(e.deltaX) < 20 || Date.now() - wheelT < 600) return;
      wheelT = Date.now(); self.goTo(self.page + (e.deltaX > 0 ? 1 : -1), true);
    });
  };

  // ---------------------------------------------------------------- iOS-style editing on the device
  // Tap = run. Long-press = context menu (like iOS quick actions); keep dragging from the menu, or drag
  // anything while jiggling, to move it to any free cell. Long-press empty space also starts jiggling.
  Deck.prototype.bindItem = function (node, zone, idx, it, run, hold) {
    var self = this, timer = null, sx = 0, sy = 0, moved = false, mode = null;
    function unpress() { node.className = node.className.replace(/ down/g, ''); }
    node.addEventListener('touchstart', function (e) {
      if (e.touches.length !== 1 || self.menuEl || self.galEl || self.gridEl) return;
      sx = e.touches[0].clientX; sy = e.touches[0].clientY; moved = false; mode = null;
      if (self.arranging) return;
      if (it.t !== 'w') node.className += ' down';
      timer = setTimeout(function () {
        unpress(); mode = 'menu'; self.openMenu(node, zone, idx, it, run, hold);
        if (navigator.vibrate) navigator.vibrate(10);
      }, 480);
    });
    node.addEventListener('touchmove', function (e) {
      var x = e.touches[0].clientX, y = e.touches[0].clientY, d = Math.abs(x - sx) + Math.abs(y - sy);
      if (mode === 'drag') { e.preventDefault(); self.dragMove(x, y); return; }
      if ((self.arranging || mode === 'menu') && zone === 'page' && d > 8) {
        if (mode === 'menu') { self.closeMenu(); self.arrange(true); }
        mode = 'drag'; e.preventDefault(); self.dragStart(node, idx, sx, sy); self.dragMove(x, y);
        return;
      }
      if (d > 10) { moved = true; clearTimeout(timer); unpress(); }
    });
    node.addEventListener('touchend', function (e) {
      clearTimeout(timer); unpress();
      if (mode === 'drag') { e.preventDefault(); mode = null; self.dragEnd(); return; }
      if (mode === 'menu') { e.preventDefault(); mode = null; return; }
      if (self.arranging) { e.preventDefault(); return; }
      if (!moved && run) { e.preventDefault(); run(); }
    });
    node.addEventListener('touchcancel', function () { clearTimeout(timer); unpress(); if (mode === 'drag') self.dragEnd(true); mode = null; });
    node.addEventListener('click', function () { if (!self.arranging && run && !self.menuEl) run(); });
  };

  function can(it) { return !PD.usable || PD.usable(it); }   // the Windows page says what its computer can't do
  function onTap(node, fn) {   // tap that never reaches the item underneath
    node.addEventListener('touchstart', function (e) { e.stopPropagation(); });
    node.addEventListener('touchmove', function (e) { e.stopPropagation(); });
    node.addEventListener('touchend', function (e) { e.stopPropagation(); e.preventDefault(); fn(); });
    node.addEventListener('click', function (e) { e.stopPropagation(); fn(); });
  }
  var G_GRID = '<rect x="4" y="4" width="7" height="7" rx="2"/><rect x="13" y="4" width="7" height="7" rx="2"/><rect x="4" y="13" width="7" height="7" rx="2"/><rect x="13" y="13" width="7" height="7" rx="2"/>';
  var G_RESIZE = G.resize || '<path d="M14 4h6v6M10 20H4v-6M20 4l-7 7M4 20l7-7"/>';

  Deck.prototype.arrange = function (on) {
    on = !!on;
    if (!!this.arranging === on || on && this.isLocked) return;
    this.arranging = on;
    this.closeMenu(); this.closeGallery(); this.closeGrid();
    this.theme();
    if (on) this.decorate();
    else {
      each(this.root.querySelectorAll('.del, .rsz'), function (n) { n.parentNode.removeChild(n); });
      if (this.pendingReload && this.opts.reload) { this.pendingReload = false; this.opts.reload(); }
    }
  };

  // Delete badges (and a size button on widgets) on every item.
  Deck.prototype.decorate = function () {
    var self = this, nodes = [], pg = this.pages[this.page], dock = q(this.root, '.dock');
    if (pg) each(pg.el.querySelectorAll('[data-zone]'), function (n) { nodes.push(n); });
    if (dock) each(dock.querySelectorAll('[data-zone]'), function (n) { nodes.push(n); });
    each(nodes, function (n) {
      if (q(n, '.del')) return;
      var zone = n.getAttribute('data-zone'), i = +n.getAttribute('data-i'), tile = /\btile\b/.test(n.className);
      var d = el('div', 'del', '<i></i>');
      (tile ? n : q(n, '.cap') || n).appendChild(d);
      onTap(d, function () { self.removeItem(zone, i); });
      if (tile) {
        var it = self.device().pages[self.page] && self.listFor(zone)[i], def = it && PD.WIDGETS[it.w];
        if (def && def.sizes.length > 1) { var z = el('div', 'rsz', icon(G_RESIZE)); n.appendChild(z); onTap(z, function () { self.cycleSize(n, i); }); }
      }
    });
  };

  Deck.prototype.listFor = function (zone, pageIdx) {
    var dev = this.device();
    return zone === 'dock' ? dev.dock.items : dev.pages[pageIdx === undefined ? this.pageOf(zone) : pageIdx].items;
  };
  Deck.prototype.pageOf = function () { return this.page; };

  Deck.prototype.commit = function () {
    var self = this;
    this.render();
    PD.saveLayout(this.layout, function (ok) { if (!ok) self.toast('Could not save to the Mac'); });
  };

  Deck.prototype.removeItem = function (zone, i) {
    var list = this.listFor(zone);
    if (!list[i]) return;
    list.splice(i, 1);
    this.commit();
  };

  Deck.prototype.cycleSize = function (node, i) {
    var g = this.geo, items = this.listFor('page'), it = items[i], def = PD.WIDGETS[it.w];
    var sizes = PD.SIZE_ORDER.filter(function (sz) { return def.sizes.indexOf(sz) >= 0; });
    it.s = sizes[(sizes.indexOf(it.s) + 1) % sizes.length];
    PD.pinAll(items, g.cols, g.rows);
    if (it.pos) PD.moveItem(items, i, it.pos[0], it.pos[1], g.cols, g.rows);
    this.toast(def.label + ' · ' + PD.SIZE_NAMES[it.s]);
    this.commit();
  };

  // ----- context menu (long-press)
  Deck.prototype.openMenu = function (node, zone, idx, it, run, hold) {
    if (this.isLocked) return;   // the locked page is not the saved layout
    var self = this, s = this.scale || 1, rr = this.root.getBoundingClientRect(), nr = node.getBoundingClientRect();
    this.closeMenu();
    var scrim = el('div', 'ctx-scrim'), menu = el('div', 'ctx'), opts = [];
    function opt(label, glyph, fn, cls) { opts.push({ label: label, glyph: glyph, fn: fn, cls: cls || '' }); }
    var where = zone === 'dock' ? 'Dock' : 'Page';
    if (it.t === 'app') { opt('Open', G.next, run); }
    if (it.t === 'claude') {
      opt('Talk to Claude', G.waveform, run); opt('New Chat', G.plus, hold);
      opt('Open Claude', G.next, function () { api.post('/claude', { text: '' }); self.toast('Opening Claude'); });
    }
    if (it.t === 'project') { opt('Open in Claude Code', G.terminal, run); }
    if (it.t === 'action') { opt(PD.ACTIONS[it.a].label, G[PD.ACTIONS[it.a].g], run); }
    if (it.t === 'w') {
      var def = PD.WIDGETS[it.w];
      each(PD.SIZE_ORDER, function (sz) {
        if (def.sizes.indexOf(sz) < 0) return;
        opt(PD.SIZE_NAMES[sz] + ' · ' + PD.sizeText(sz), it.s === sz ? '<path d="M5 12.5l4.5 4.5L19 7.5"/>' : '', function () {
          var g = self.geo, items = self.listFor('page');
          it.s = sz; PD.pinAll(items, g.cols, g.rows);
          if (it.pos) PD.moveItem(items, idx, it.pos[0], it.pos[1], g.cols, g.rows);
          self.commit();
        });
      });
    }
    opt('Edit Deck', G.pencil || '<path d="M5 19l1-4L16 5l3 3L9 18z"/>', function () { self.arrange(true); });
    if (zone !== 'dock') opt('Grid Size', G_GRID, function () { self.arrange(true); self.openGrid(); });
    opt('Remove from ' + where, '<path d="M5 7h14M10 7V5h4v2M7 7l1 12h8l1-12"/>', function () { self.removeItem(zone, idx); }, 'red');
    menu.innerHTML = opts.map(function (o, i) { return '<div class="ci ' + o.cls + '" data-o="' + i + '"><span>' + esc(o.label) + '</span>' + (o.glyph ? icon(o.glyph) : '') + '</div>'; }).join('');
    this.root.appendChild(scrim); this.root.appendChild(menu);
    // place under the item, or above it when there is no room
    var x = (nr.left - rr.left) / s, y = (nr.bottom - rr.top) / s + 8, mw = menu.offsetWidth, mh = menu.offsetHeight;
    if (y + mh > this.H - 8) y = (nr.top - rr.top) / s - mh - 8;
    px(menu, { left: Math.max(8, Math.min(this.W - mw - 8, x)), top: Math.max(8, y) });
    this.menuEl = menu; this.scrimEl = scrim;
    onTap(scrim, function () { self.closeMenu(); });
    each(menu.querySelectorAll('.ci'), function (c) {
      onTap(c, function () { var o = opts[+c.getAttribute('data-o')]; self.closeMenu(); if (o.fn) o.fn(); });
    });
  };
  Deck.prototype.closeMenu = function () {
    if (this.menuEl) { this.root.removeChild(this.menuEl); this.root.removeChild(this.scrimEl); }
    this.menuEl = this.scrimEl = null;
  };

  // ----- how many columns and rows this page has: fewer cells, bigger apps
  Deck.prototype.openGrid = function () {
    if (this.isLocked) return;
    var self = this, sh = el('div', 'gridsh'); this.closeGallery(); this.closeGrid();
    each(['touchstart', 'touchmove', 'touchend', 'mousedown', 'click'], function (n) { sh.addEventListener(n, function (e) { e.stopPropagation(); }); });
    this.gridEl = sh; this.root.appendChild(sh); this.fillGrid();
  };
  Deck.prototype.closeGrid = function () { var g = this.gridEl; this.gridEl = null; if (g && g.parentNode) g.parentNode.removeChild(g); };
  Deck.prototype.fillGrid = function () {
    var self = this, sh = this.gridEl, dev = this.device(), pg = dev.pages[this.page], now = PD.gridOf(this.kind, dev, pg), most = this.p.most, over = this.overflow.length;
    function step(i, name) { return '<div class="gst"><span>' + name + '</span><b data-s="' + i + ',-1"' + (now[i] <= (i ? 1 : 2) ? ' class="off"' : '') + ' role="button" aria-label="Fewer ' + name + '">−</b><em class="num">' + now[i] + '</em><b data-s="' + i + ',1"' + (now[i] >= most[i] ? ' class="off"' : '') + ' role="button" aria-label="More ' + name + '">+</b></div>'; }
    sh.innerHTML = '<div class="grw">' + PD.gridChoices(this.kind).map(function (c) { return '<span class="gch num' + (c[0] === now[0] && c[1] === now[1] ? ' on' : '') + '" role="button" data-g="' + c.join() + '">' + c.join('×') + '</span>'; }).join('') +
      step(0, 'Columns') + step(1, 'Rows') + '</div><div class="grw"><span class="gch" data-all="1" role="button">Use on all pages</span>' +
      (over ? '<span class="gch warn" data-over="1" role="button">' + over + (over > 1 ? ' don’t fit' : ' doesn’t fit') + ' · Move to a new page</span>' : '') + '<span class="gch go" data-x="1" role="button">Done</span></div>';
    function set(g, all) { PD.setGrid(self.kind, dev, pg, g, all); self.commit(); self.fillGrid(); }
    each(sh.querySelectorAll('.gch, .gst b'), function (n) {
      onTap(n, function () {
        var g = n.getAttribute('data-g'), s = n.getAttribute('data-s');
        if (g) set(g.split(',').map(Number));
        else if (s) { s = s.split(',').map(Number); var to = [now[0], now[1]]; to[s[0]] += s[1]; set(to); }
        else if (n.getAttribute('data-all')) { set(now, true); self.toast('All pages are ' + now.join('×')); }
        else if (n.getAttribute('data-over')) { PD.spill(dev, self.page, self.overflow); self.commit(); self.fillGrid(); self.toast('Moved to ' + dev.pages[self.page + 1].name); }
        else self.closeGrid();
      });
    });
  };

  // ----- free dragging between cells (and across pages at the screen edge)
  Deck.prototype.dragStart = function (node, idx) {
    var D = this.dragging = { node: node, idx: idx, left: parseFloat(node.style.left) || 0, top: parseFloat(node.style.top) || 0, cell: null, edge: 0 };
    var t = node.getBoundingClientRect(); D.sx = null; D.rect = t;
    node.className += ' lifted';
    this.ph = el('div', 'ph');
    this.pages[this.page].el.insertBefore(this.ph, this.pages[this.page].el.firstChild);
  };
  Deck.prototype.dragMove = function (x, y) {
    var D = this.dragging, self = this; if (!D) return;
    if (D.sx === null) { D.sx = x; D.sy = y; }
    var s = this.scale || 1, g = this.geo, dx = (x - D.sx) / s, dy = (y - D.sy) / s;
    D.node.style.webkitTransform = D.node.style.transform = 'translate3d(' + dx + 'px,' + dy + 'px,0) scale(1.06)';
    var it = this.listFor('page')[D.idx], d = dims(it, g.cols, g.rows);
    var c = Math.round((D.left + dx - g.pad) / (g.cw + g.gap)), r = Math.round((D.top + dy) / (g.ch + g.gap));
    c = Math.max(0, Math.min(g.cols - d[0], c)); r = Math.max(0, Math.min(g.rows - d[1], r));
    D.cell = [c, r];
    px(this.ph, { left: g.pad + c * (g.cw + g.gap), top: r * (g.ch + g.gap), width: d[0] * g.cw + (d[0] - 1) * g.gap, height: d[1] * g.ch + (d[1] - 1) * g.gap });
    var stageX = (x - this.root.getBoundingClientRect().left) / s, edge = stageX < 24 ? -1 : stageX > this.W - 24 ? 1 : 0;
    if (edge !== D.edge) {
      clearTimeout(D.et); D.edge = edge;
      if (edge) D.et = setTimeout(function () { self.dragToPage(edge); }, 650);
    }
  };
  Deck.prototype.dragEnd = function (cancel) {
    var D = this.dragging; if (!D) return;
    clearTimeout(D.et); this.dragging = null;
    if (cancel || !D.cell) { this.render(); return; }
    var g = this.geo;
    PD.moveItem(this.listFor('page'), D.idx, D.cell[0], D.cell[1], g.cols, g.rows);
    this.commit();
  };
  Deck.prototype.dragToPage = function (dir) {
    var D = this.dragging, dev = this.device(), to = this.page + dir; if (!D) return;
    if (to < 0 || to >= dev.pages.length) return;
    var g = this.geos[to], item = dev.pages[this.page].items.splice(D.idx, 1)[0];
    delete item.pos;
    var ok = PD.addItem(dev.pages[to].items, item, g.cols, g.rows);
    if (!ok) dev.pages[this.page].items.splice(D.idx, 0, item);
    clearTimeout(D.et); this.dragging = null;
    if (ok) { this.page = to; store('page-' + this.kind, String(to)); if (this.opts.onPage) this.opts.onPage(to); }
    this.toast(ok ? 'Moved to ' + dev.pages[to].name : dev.pages[to].name + ' is full');
    this.commit();
  };

  // ----- Talk to Claude (Siri-style sheet). Modern Safari on the secure page listens with the device's own
  // mic (iPads aren't Continuity microphones for the Mac, so the words travel instead of the audio);
  // elsewhere the sheet takes typed or keyboard-dictated text. The first message starts a new chat,
  // anything within 5 minutes continues it.
  PD.talkAt = 0;
  // On the Home Screen, Safari offers speech recognition that starts and then never answers: type or dictate there.
  function onHomeScreen() { return !!navigator.standalone || !!(root.matchMedia && matchMedia('(display-mode: standalone)').matches); }
  Deck.prototype.talk = function (mode) {
    // The 4S has no speech recognition of its own: the Mac listens through its microphone instead.
    if (this.kind === 'classic' && mode !== 'note' && PD.data.voice && PD.data.voice.on) { api.post('/voice', { cmd: 'listen' }, PD.refresh); return; }
    var self = this, R = root.SpeechRecognition || root.webkitSpeechRecognition, listen = !!(R && root.isSecureContext && !onHomeScreen());
    this.closeTalk();
    var note = mode === 'note', cont = !note && mode !== 'ask' && Date.now() - PD.talkAt < 5 * 60000;
    var scrim = el('div', 'ctx-scrim'), t = el('div', 'talk');
    t.innerHTML = '<div class="tk-orb' + (note ? ' note' : '') + '"><i></i><i></i>' + icon(note ? G.note : G.claude) + '</div>' +
      '<div class="tk-h">' + (note ? 'New Note' : cont ? 'Reply to Claude' : mode === 'ask' ? 'Ask Claude' : 'Talk to Claude') + '</div>' +
      (listen ? '<div class="tk-tx">Listening…</div>' : '<textarea class="tk-in" dir="auto" placeholder="Type, or use the keyboard’s dictation key"></textarea>') +
      '<div class="tk-b"><span class="tk-x">Cancel</span><span class="tk-s">' + (listen ? 'Done' : 'Send') + '</span></div>' +
      (!listen && PD.modern && !root.isSecureContext ? '<div class="tk-hint">Open the secure deck to talk instead of typing.</div>' : '');
    this.root.appendChild(scrim); this.root.appendChild(t);
    this.talkEl = t; this.talkScrim = scrim;
    var text = '', rec = null, sent = false, watch = null;
    function setState(cls, msg) { t.className = 'talk ' + cls; var tx = q(t, '.tk-tx'); if (tx && msg !== undefined) tx.textContent = msg; }
    function send() {
      if (sent) return;
      var msg = (listen ? text : q(t, '.tk-in').value).replace(/^\s+|\s+$/g, '');
      if (!msg) { if (listen) setState('idle', 'Didn’t catch that. Tap the orb to try again.'); return; }
      sent = true;
      if (note) {
        api.post('/note', { text: msg }, function (s, tx) {
          var ok = s === 200 && /true/.test(tx);
          self.closeTalk();
          self.toast(ok ? 'Saved to Notes' : 'Could not save the note (allow Redeck to control Notes on the Mac)');
        });
        return;
      }
      var body = cont ? { text: msg, mode: 'reply' } : { text: msg, send: '1' };
      api.post('/claude', body, function (s) {
        if (s !== 200) { self.toast('Could not reach the Mac'); sent = false; return; }
        PD.talkAt = Date.now();
        self.closeTalk();
        self.toast(cont ? 'Sent to Claude' : 'New conversation with Claude');
      });
    }
    // Nothing heard, and no word from Safari either: let go of the microphone and offer the keyboard instead.
    function useKeyboard() {
      var old = rec; rec = null; clearTimeout(watch);
      if (old) { old.onresult = old.onerror = old.onend = null; try { old.abort(); } catch (e) {} }
      if (!listen || self.talkEl !== t) return;
      listen = false;
      var box = el('div', '', '<textarea class="tk-in" dir="auto" placeholder="Type, or use the keyboard’s dictation key"></textarea>').firstChild, tx = q(t, '.tk-tx');
      box.value = text; tx.parentNode.replaceChild(box, tx);
      q(t, '.tk-s').textContent = 'Send'; setState('');
      typing();
    }
    function typing() {   // at the top, so the keyboard doesn't cover it
      var inp = q(t, '.tk-in');
      inp.onfocus = function () { t.className = 'talk typing'; };
      inp.focus();
    }
    function finish() {   // Safari normally ends by itself a moment after stop()
      rec.stop(); clearTimeout(watch);
      watch = setTimeout(function () { if (rec) { if (text) { var said = rec; rec = null; said.onend = said.onerror = null; said.abort(); send(); } else useKeyboard(); } }, 1500);
    }
    function start() {
      if (!listen) { typing(); return; }
      text = ''; sent = false;
      rec = new R(); rec.lang = navigator.language || 'en-US'; rec.interimResults = true; rec.continuous = false;
      rec.onresult = function (e) {
        var fin = '', interim = '';
        for (var i = 0; i < e.results.length; i++) { if (e.results[i].isFinal) fin += e.results[i][0].transcript; else interim += e.results[i][0].transcript; }
        text = fin + interim; setState('live', text || 'Listening…');
        if (text) clearTimeout(watch);
      };
      rec.onerror = function (e) { clearTimeout(watch); setState('idle', e.error === 'not-allowed' ? 'Allow the microphone for this page in Safari.' : 'Could not hear you. Tap to try again.'); rec = null; };
      rec.onend = function () { rec = null; clearTimeout(watch); if (text) send(); else if (!sent) setState('idle', 'Didn’t catch that. Tap the orb to try again.'); };
      setState('live', 'Listening…');
      watch = setTimeout(function () { if (rec && !text) useKeyboard(); }, 8000);
      try { rec.start(); } catch (e) { useKeyboard(); }
    }
    onTap(q(t, '.tk-orb'), function () { if (rec) finish(); else start(); });
    onTap(q(t, '.tk-x'), function () { clearTimeout(watch); if (rec) rec.abort(); self.closeTalk(); });
    onTap(q(t, '.tk-s'), function () { if (rec) finish(); else send(); });
    onTap(scrim, function () { clearTimeout(watch); if (rec) rec.abort(); self.closeTalk(); });
    start();   // must run inside the tap so iOS allows the mic / keyboard
  };
  // ----- WhatsApp conversation: bubbles, quick replies, reply field (voice dictation on modern devices)
  Deck.prototype.waOpen = function (chat) {
    var self = this; this.waClose();
    var scrim = el('div', 'ctx-scrim'), sh = el('div', 'wa-sheet');
    this.root.appendChild(scrim); this.root.appendChild(sh);
    this.waEl = sh; this.waScrim = scrim;
    onTap(scrim, function () { self.waClose(); });
    this.waPane(sh, chat, true);
  };
  Deck.prototype.waClose = function () {
    if (this.waEl) { clearInterval(this.waEl.timer); this.root.removeChild(this.waEl); this.root.removeChild(this.waScrim); }
    this.waEl = this.waScrim = null;
  };
  Deck.prototype.waPane = function (box, chat, sheet) {
    var self = this, info = {}, R = root.SpeechRecognition || root.webkitSpeechRecognition, canTalk = !!(R && root.isSecureContext && !onHomeScreen());
    clearInterval(box.timer);
    box.innerHTML = '<div class="row wa-top">' + (sheet ? '<span class="wa-x press">' + icon(G.chevleft || '<path d="M15 5l-7 7 7 7"/>') + '</span>' : '') +
      '<span class="wa-who grow ell">…</span></div><div class="wa-msgs"></div><div class="wa-quick"></div>' +
      '<div class="row wa-comp"><input class="wa-in" placeholder="Message" autocorrect="on">' + (canTalk ? '<span class="wa-mic press">' + icon(G.mic) + '</span>' : '') + '<span class="wa-send press">' + icon(G.send) + '</span></div><div class="wa-note"></div>';
    var msgs = q(box, '.wa-msgs'), input = q(box, '.wa-in'), key = '';
    each(['touchstart', 'touchmove', 'touchend'], function (t) { box.addEventListener(t, function (ev) { ev.stopPropagation(); }); });   // no page swipe / long-press inside
    if (sheet) onTap(q(box, '.wa-x'), function () { self.waClose(); });
    function load() {
      api.json('/whatsapp/messages', 'chat=' + chat, function (j) {
        if (!j) return;
        info = j;
        q(box, '.wa-who').innerHTML = waAvatar({ name: j.name, group: j.group }) + '<b>' + esc(j.name || 'Chat') + '</b>';
        q(box, '.wa-note').textContent = j.canSend ? '' : (j.group ? 'Group chat: ' : '') + 'your reply is copied and WhatsApp opens on the Mac to paste it.';
        var k = JSON.stringify(j.messages || []); if (k === key) return; key = k;
        var lastDay = '';
        msgs.innerHTML = (j.messages || []).map(function (m) {
          var day = new Date(m.at).toDateString(), sep = day !== lastDay ? '<div class="wa-day">' + waTime(m.at).replace(/^\d+:\d+.*$/, 'Today') + '</div>' : '';
          lastDay = day;
          return sep + '<div class="wa-b ' + (m.me ? 'me' : 'them') + (m.media ? ' media' : '') + '">' + (j.group && !m.me && m.from ? '<i class="wa-from">' + esc(m.from) + '</i>' : '') +
            esc(m.text) + '<span class="wa-t">' + hm(m.at) + '</span></div>';
        }).join('');
        msgs.scrollTop = msgs.scrollHeight;
      });
    }
    function send(text) {
      text = (text === undefined ? input.value : text).replace(/^\s+|\s+$/g, '');
      if (!text) return;
      input.value = ''; input.blur();
      var b = el('div', 'wa-b me pending', esc(text) + '<span class="wa-t">…</span>'); msgs.appendChild(b); msgs.scrollTop = msgs.scrollHeight;
      api.post('/whatsapp/reply', { chat: chat, text: text }, function (st, t) {
        var j = {}; try { j = JSON.parse(t); } catch (x) {}
        if (j.result === 'sent') { self.toast('Sent'); b.className = 'wa-b me'; setTimeout(load, 1500); }
        else if (j.result === 'copied') { self.toast('Reply copied: paste it in WhatsApp on the Mac'); b.className = 'wa-b me copied'; }
        else { self.toast('Could not send'); b.parentNode.removeChild(b); input.value = text; }
      });
    }
    q(box, '.wa-quick').innerHTML = ['OK', 'On my way', 'Call you later', 'Thanks!'].map(function (t) { return '<span class="wa-q press">' + esc(t) + '</span>'; }).join('');
    each(box.querySelectorAll('.wa-q'), function (qb) { onTap(qb, function () { send(qb.textContent); }); });
    onTap(q(box, '.wa-send'), function () { send(); });
    input.addEventListener('keydown', function (ev) { if (ev.keyCode === 13) { ev.preventDefault(); send(); } });
    var mic = q(box, '.wa-mic');
    if (mic) onTap(mic, function () {
      var rec = new R(); rec.lang = navigator.language || 'en-US'; rec.interimResults = true;
      mic.className = 'wa-mic press live';
      rec.onresult = function (ev) { var t = ''; for (var i = 0; i < ev.results.length; i++) t += ev.results[i][0].transcript; input.value = t; };
      rec.onend = function () { mic.className = 'wa-mic press'; };
      rec.onerror = function () { mic.className = 'wa-mic press'; self.toast('Could not hear you'); };
      rec.start();
    });
    load();
    box.timer = setInterval(load, 4000);
  };

  Deck.prototype.pickProject = function () {
    this.galPick = true;   // tapping a project opens it instead of adding a key
    this.openGallery('projects');
  };
  Deck.prototype.closeTalk = function () {
    var at = document.activeElement;
    if (this.talkEl && at && this.talkEl.contains(at)) at.blur();   // puts the keyboard away before its field goes
    each([this.talkEl, this.talkScrim], function (n) { if (n && n.parentNode) n.parentNode.removeChild(n); });
    this.talkEl = this.talkScrim = null;
  };

  // ----- "+" gallery: add widgets (in any size), controls and apps to the current page
  Deck.prototype.openGallery = function (tab) {
    var self = this, picking = this.galPick && tab === 'projects'; this.closeGallery(); this.galPick = picking;
    tab = tab || 'widgets';
    var gal = this.galEl = el('div', 'gal');
    gal.innerHTML = '<div class="gh"><div class="gseg"><span data-t="widgets">Widgets</span><span data-t="controls">Controls</span><span data-t="apps">Apps</span>' + (can({ t: 'project' }) ? '<span data-t="projects">Projects</span>' : '') + '</div><div class="gx">Done</div></div>' +
      (tab === 'apps' ? '<input class="gf" placeholder="Search apps" autocorrect="off" autocapitalize="none">' : '') + '<div class="gb"></div>';
    this.root.appendChild(gal);
    if (this.galPick) q(gal, '.gseg').innerHTML = '<span class="on">Open in Claude Code</span>';
    each(gal.querySelectorAll('.gseg span'), function (sp) {
      if (sp.getAttribute('data-t') === tab) sp.className = 'on';
      tap(sp, function () { self.openGallery(sp.getAttribute('data-t')); });
    });
    tap(q(gal, '.gx'), function () { self.closeGallery(); });
    var body = q(gal, '.gb');
    function fill(filter) {
      var html = [];
      if (tab === 'widgets') each(Object.keys(PD.WIDGETS), function (k) {
        var w = PD.WIDGETS[k]; if (w.modern && !PD.modern || !can({ t: 'w', w: k })) return;
        html.push('<div class="gw row"><span class="ge">' + PD.widgetIcon(k) + '</span><div class="grow"><b>' + esc(w.label) + '</b><small>' + esc(w.desc) + '</small></div><div class="gsz">' +
          PD.SIZE_ORDER.filter(function (sz) { return w.sizes.indexOf(sz) >= 0; }).map(function (sz) { return '<span data-add="w:' + k + ':' + sz + '">' + PD.SIZE_NAMES[sz] + '</span>'; }).join('') + '</div></div>');
      });
      if (tab === 'controls') each(Object.keys(PD.ACTIONS), function (k) {
        var a = PD.ACTIONS[k]; if (a.old || a.modern && !PD.modern || !can({ t: 'action', a: k })) return;
        html.push('<div class="gk" data-add="a:' + k + '"><div class="gi">' + icon(G[a.g]) + '</div><span>' + esc(a.label) + '</span></div>');
      });
      if (tab === 'controls' && self.kind === 'phone' && !self.opts.edit && PD.addPC) html.push('<div class="gk" data-add="x:"><div class="gi">' + icon(PD.WINLOGO) + '</div><span>Windows PC</span></div>');
      if (tab === 'projects') {
        if (!PD.projects) { body.innerHTML = '<div class="empty" style="padding:20px">Loading projects…</div>'; PD.loadProjects(function () { fill(filter); }); return; }
        if (!PD.projects.length) html.push('<div class="empty" style="padding:20px">No projects found. Open a folder in Claude Code once, or keep repositories in ~/Developer, ~/Projects or ~/code.</div>');
        each(PD.projects, function (p) {
          html.push('<div class="ga row" data-add="j:' + esc(p.path) + '"><span class="gi pjg">' + icon(G.code) + '</span><div class="grow"><span>' + esc(p.name) + '</span><small>' + esc(p.path.replace(/^\/Users\/[^\/]+/, '~')) + '</small></div></div>');
        });
      }
      if (tab === 'apps') {
        var f = (filter || '').toLowerCase(), n = 0, lazy = 'loading' in HTMLImageElement.prototype;
        if (can({ t: 'claude' }) && (!f || 'claude'.indexOf(f) >= 0)) html.push('<div class="ga row" data-add="c:"><span class="gi" style="background:#d97757;color:#fff">' + icon(G.waveform) + '</span><span>Talk to Claude</span></div>');
        each(PD.launcher.all, function (a) {
          if (f && a.name.toLowerCase().indexOf(f) < 0) return;
          if (n++ > 60 && !lazy) return;   // an old phone can't hold hundreds of icons: it has the search
          html.push('<div class="ga row" data-add="p:' + esc(a.path) + '"><img loading="lazy" src="' + esc(PD.iconUrl(a.path)) + '"><span>' + esc(a.name) + '</span></div>');
        });
        if (f && !n) html.push('<div class="empty" style="padding:20px">No app with this name. A new app shows up here after a minute or two.</div>');
      }
      body.innerHTML = html.join('');
    }
    fill('');
    if (tab === 'apps') { var had = JSON.stringify(PD.launcher.all); PD.loadLauncher(function (ok) { if (ok && self.galEl === gal && JSON.stringify(PD.launcher.all) !== had) fill((q(gal, '.gf') || {}).value); }); }   // apps installed since the deck was opened
    var f = q(gal, '.gf'); if (f) f.addEventListener('input', function () { fill(f.value); });
    // tap (not scroll) on an entry adds it
    var bx = 0, by = 0, bm = false;
    body.addEventListener('touchstart', function (e) { bx = e.touches[0].clientX; by = e.touches[0].clientY; bm = false; });
    body.addEventListener('touchmove', function (e) { if (Math.abs(e.touches[0].clientX - bx) + Math.abs(e.touches[0].clientY - by) > 8) bm = true; });
    body.addEventListener('touchend', function (e) { if (!bm) { var t = closest(e.target, 'data-add', body); if (t) { e.preventDefault(); self.addFromGallery(t.getAttribute('data-add')); } } });
    body.addEventListener('click', function (e) { var t = closest(e.target, 'data-add', body); if (t) self.addFromGallery(t.getAttribute('data-add')); });
  };
  Deck.prototype.closeGallery = function () {
    var g = this.galEl, a = document.activeElement; this.galEl = null;
    if (g && a && g.contains(a)) a.blur();   // puts the keyboard away before its field goes
    if (g && g.parentNode) g.parentNode.removeChild(g);
    this.galPick = false; };
  Deck.prototype.addFromGallery = function (code) {
    var kind = code.slice(0, 1), rest = code.slice(2), item, self = this;
    if (this.galPick && kind === 'j') {
      this.closeGallery();
      api.post('/project', { path: rest }, function (st, t) { self.toast(st === 200 && /true/.test(t) ? 'Claude Code · ' + rest.split('/').pop() : 'Could not open the project'); });
      return;
    }
    if (kind === 'x') { this.closeGallery(); this.arrange(false); if (PD.addPC) PD.addPC(); return; }
    if (kind === 'w') { var p = rest.split(':'); item = { t: 'w', w: p[0], s: p[1] }; }
    else if (kind === 'a') item = { t: 'action', a: rest };
    else if (kind === 'c') item = { t: 'claude' };
    else if (kind === 'j') { var pj = find(PD.projects || [], function (x) { return x.path === rest; }); item = { t: 'project', path: rest, name: pj ? pj.name : rest.split('/').pop() }; }
    else { var a = PD.appByPath(rest); item = { t: 'app', path: rest, name: a ? a.name : '' }; }
    // This page, else the next one with room, else a new page: adding always works.
    var g, pages = this.device().pages, n = pages.length, to = -1, i;
    for (i = 0; i < n && to < 0; i++) if (g = this.geos[(this.page + i) % n], PD.addItem(pages[(this.page + i) % n].items, item, g.cols, g.rows)) to = (this.page + i) % n;
    if (to < 0) {
      var fresh = { id: PD.uid(), name: 'Page ' + (n + 1), icon: 'sparkles', shortcut: '', items: [] };
      g = this.geometry(-1);
      if (!PD.addItem(fresh.items, item, g.cols, g.rows)) { this.toast('This is too large for this screen'); return; }
      to = pages.push(fresh) - 1;
    }
    var full = to !== this.page; this.page = to;
    this.closeGallery();
    this.commit();
    this.toast(full ? 'That page was full: added to ' + pages[to].name : 'Added to ' + pages[to].name);
  };

  // ---------------------------------------------------------------- data
  Deck.prototype.update = function (d, all) {
    if (!this.layout) return;
    this.theme();
    var tp = PD.timeParts(PD.macDate());
    q(this.hdr, '.htime').textContent = tp.time;
    q(this.hdr, '.hampm').textContent = tp.ampm;
    q(this.hdr, '.hdate').textContent = this.kind === 'phone' ? tp.short : tp.long;
    q(this.hdr, '.link').className = 'link' + (d.mac ? ' ok' : '');
    if (d.mac) q(this.hdr, '.mac').textContent = d.mac.replace(/^\S+['’]s?\s+/, '');
    if (this.kind === 'phone') { ccPoll({ edit: this.opts.edit }); this.status(d); }
    this.ticker(d);
    var self = this;
    // Only the visible page and its neighbours update: keeps the 4S responsive.
    each(this.pages, function (pg, i) {
      if (!all && Math.abs(i - self.page) > 1) return;
      each(pg.live, function (w) { try { w.update(d); } catch (e) { if (root.console) console.log(e); } });
    });
    each(this.dockLive, function (w) { w.update(d); });
    this.tabBadges(d);
    if (!this.opts.edit) this.notes(d.notes);
  };

  Deck.prototype.tick = function () {
    var pg = this.pages && this.pages[this.page];
    if (pg) each(pg.live, function (w) { if (w.tick) w.tick(); });
    if (this.hdr) { var tp = PD.timeParts(PD.macDate()); q(this.hdr, '.htime').textContent = tp.time; }
    this.restTick();
  };

  Deck.prototype.ticker = function (d) {
    var t = q(this.hdr, '.ticker'), inner = q(t, '.in');
    var html = batteryList(d).map(function (b) {
      return '<span class="tk ' + levelClass(b) + '"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round">' + (BICON[b.kind] || BICON.keyboard) + '</svg>' + b.level + '%</span>';
    }).join('');
    if (html === this.tickerHtml) return;
    this.tickerHtml = html;
    inner.className = 'in'; inner.innerHTML = html;
    if (html && t.scrollWidth > t.clientWidth + 2) { inner.innerHTML = html + html; inner.className = 'in roll'; }
  };

  Deck.prototype.tabBadges = function (d) {
    var tabs = this.hdr && q(this.hdr, '.tabs'); if (!tabs) return;
    var badges = (d.notes || {}).badges || {}, dev = this.device();
    each(tabs.children, function (t, i) {
      var n = 0;
      each(dev.pages[i].items, function (it) {
        var a = it.t === 'app' ? PD.appByPath(it.path) || (it.name && PD.appByName(it.name)) : it.t === 'claude' ? PD.appByName('Claude') : null;
        var v = a && badges[a.path]; if (v) n += parseInt(v, 10) || 1;
      });
      var b = q(t, 'b');
      if (n && !b) { b = el('b'); t.appendChild(b); }
      if (b) { if (n) b.textContent = n > 99 ? '99+' : n; else t.removeChild(b); }
    });
  };

  // New Mac notifications slide in as banners (the first poll only records what is already there).
  Deck.prototype.notes = function (notes) {
    if (!notes) return;
    var items = notes.items || [], self = this, cfg = this.layout.notifications || {};
    if (!this.seen) { this.seen = {}; each(items, function (it) { self.seen[it.id] = 1; }); return; }
    var fresh = items.filter(function (it) { return !self.seen[it.id]; });
    each(fresh, function (it) { self.seen[it.id] = 1; });
    if (cfg.banners === false) return;
    fresh.slice(0, 3).reverse().forEach(function (it) { self.banners.push(it); });
    if (!this.bannerItem) this.nextBanner();
  };
  Deck.prototype.nextBanner = function () {
    var it = this.banners.shift(), self = this, b = this.bannerEl;
    this.bannerItem = it || null;
    if (!it) return;
    var img = it.path ? '<img src="' + esc(PD.iconUrl(it.path)) + '">' : '<span class="nfb big">' + icon(G.bell) + '</span>';
    b.innerHTML = '<div class="row">' + img + '<div class="grow"><div class="row"><span class="ba grow ell">' + esc(it.app) + '</span><span class="ba">now</span></div>' +
      '<div class="bt ell">' + esc(it.title || it.app) + '</div>' + (it.body ? '<div class="bb ell">' + esc(it.body) + '</div>' : '') + '</div></div>';
    b.className = 'banner on';
    clearTimeout(this.bT); this.bT = setTimeout(function () { self.hideBanner(); }, 4200);
  };
  Deck.prototype.hideBanner = function () {
    var self = this;
    this.bannerEl.className = 'banner';
    clearTimeout(this.bT);
    setTimeout(function () { self.bannerItem = null; self.nextBanner(); }, 450);
  };

  Deck.prototype.toast = function (msg) {
    var t = this.toastEl; if (!t) return;
    t.textContent = msg;
    if (this.kind === 'phone') { t.className = 'toast on'; clearTimeout(this.tT); this.tT = setTimeout(function () { t.className = 'toast'; }, 1800); return; }
    t.style.display = 'block';
    clearTimeout(this.tT); this.tT = setTimeout(function () { t.style.display = 'none'; }, 1800);
  };

  // ---------------------------------------------------------------- sleep
  // While the Mac's screen sleeps, or the Mac stops answering, the deck shows a sleeping face. A tap wakes the Mac: the
  // request is repeated for a while, because a Mac that is fully asleep only listens for a few seconds now and then.
  var FACE = '<svg viewBox="0 0 120 120" xmlns="http://www.w3.org/2000/svg"><circle class="hd" cx="60" cy="60" r="52"/>' +
    '<g class="ck"><ellipse cx="30" cy="71" rx="7" ry="4.5"/><ellipse cx="90" cy="71" rx="7" ry="4.5"/></g>' +
    '<g class="ln shut"><path d="M32 57q8 8 16 0M72 57q8 8 16 0"/><ellipse cx="60" cy="79" rx="4.5" ry="5"/></g>' +
    '<g class="ln open"><path d="M40 52v7M80 52v7M47 74q13 12 26 0"/></g></svg>';
  var LOST = 4, TRY_FOR = 90000;   // unanswered polls before the Mac counts as asleep; how long a tap keeps trying

  // ---------- resting: a dim clock that wanders, or plain black. Both keep a still picture from burning into the screen;
  // on an OLED iPhone black pixels are off. A touch brings the deck back and never presses what is under it.
  var CLOCK = '<div class="ntc"><div class="ntd"><span class="nth"></span><span class="nts"><i></i><i></i></span><span class="ntm"></span></div>' +
    '<div class="ntb"><span class="nt2"></span><span class="nt3"></span></div><div class="ntp"><i></i></div></div>';
  var REST_AFTER = (+(/rest=(\d+)/.exec(location.search) || [])[1] || 1800) * 1000;
  // One short line under the clock: what is playing, then the next appointment, in turns.
  function clockLine() {
    var d = PD.data, out = [], mu = d.music || {}, now = Date.now() + macTime.skew;
    if (timer.run) return 'Focus · ' + Math.ceil(timer.remaining() / 60) + ' min left';
    if (mu.playing && mu.title) out.push('♪ ' + mu.title + (mu.artist ? ' · ' + mu.artist : ''));
    var ev = d.locked ? null : find((d.agenda || {}).events || [], function (e) { return !e.allDay && e.start > now; });   // a locked Mac keeps its calendar to itself
    if (ev) out.push((PD.macDate(ev.start).toDateString() === PD.macDate().toDateString() ? '' : 'Tomorrow ') + hm(ev.start) + ' · ' + ev.title);
    return out.length ? out[Math.floor(now / 12000) % out.length] : '';
  }
  // The color follows the day: dawn, daylight, sunset, night.
  function clockHue(h) { return h < 5 ? 'n' : h < 9 ? 'd' : h < 17 ? 'l' : h < 21 ? 's' : 'n'; }
  function drawClock(host, note, deck) {
    var c = q(host, '.ntc'), now = PD.macDate(), t = PD.timeParts(now).time.split(/[:.]/), minute = Math.floor(now.getTime() / 60000);
    if (!c) return;
    q(c, '.nth').textContent = ('0' + t[0]).slice(-2); q(c, '.ntm').textContent = t[1];
    q(c, '.nt2').textContent = DAYS[now.getDay()].slice(0, 3) + ' ' + now.getDate() + ' ' + MONTHS[now.getMonth()].slice(0, 3);
    q(c, '.nt3').textContent = note || clockLine();
    q(c, '.ntp i').style.width = (now.getSeconds() + 1) / 60 * 100 + '%';
    var hr = now.getHours();
    c.className = 'ntc h-' + clockHue(hr) + (deck.kind === 'phone' && (hr >= 23 || hr < 6) ? ' h-r' : '');   // red late at night, like StandBy
    if (c.spot === Math.floor(minute / 2) && c.W === deck.W) return;
    var first = c.spot === undefined; c.spot = Math.floor(minute / 2); c.W = deck.W;
    // Safari leaves bits of the big digits behind when they slide: fade out, move the whole layer, fade in.
    function move() {
      var x = Math.random() * Math.max(0, deck.W - c.offsetWidth - 24) + 12, y = Math.random() * Math.max(0, deck.H - c.offsetHeight - 24) + 12;
      c.style.webkitTransform = c.style.transform = 'translate3d(' + Math.round(x) + 'px,' + Math.round(y) + 'px,0)'; c.style.opacity = 1;
    }
    if (first) move(); else { c.style.opacity = 0; setTimeout(move, 900); }
  }
  Deck.prototype.rest = function (mode) {
    var self = this;
    if (this.restEl && this.restEl.parentNode) this.restEl.parentNode.removeChild(this.restEl);
    this.restEl = null; this.restMode = mode || null;
    if (mode) this.dim(false);
    if (!mode) return;
    var e = this.restEl = el('div', 'rest ' + mode, '<div class="void"></div>' + (mode === 'clock' ? CLOCK : ''));
    each(['touchstart', 'touchmove', 'touchend', 'mousedown'], function (t) { e.addEventListener(t, function (x) { x.stopPropagation(); }); });
    tap(e, function () { self.touched = Date.now(); self.rest(null); });
    this.root.appendChild(e);
    if (mode === 'clock') drawClock(e, '', this);
  };
  // The Mac was locked: nobody is working, so rest at once. A touch still shows the deck for half a minute (for the music);
  // unlocking brings it back.
  Deck.prototype.lockState = function (on) {
    if (on === !!this.isLocked) return;
    this.isLocked = on;
    if (on) {
      this.closeTalk(); this.waClose(); if (this.sdEl) this.soundSheet(); if (this.inEl) this.inputSheet(); this.closeGrid(); this.closeGallery(); this.arranging = this.dragging = false;
      this.openPage = this.page; this.page = 0; this.rest(null); this.tfEl = null;
      this.setLayout(this.layout); this.rest('clock');
    } else {
      this.rest(null); this.page = this.openPage || 0; this.touched = Date.now();
      this.setLayout(this.openLayout || this.layout); this.openLayout = null;
      if (this.pendingReload && this.opts.reload) { this.pendingReload = false; this.opts.reload(); }
    }
  };
  // ---------- Claude Code asks for permission: the whole request, Allow once or Deny. It also goes away when it was answered on the Mac.
  Deck.prototype.approvals = function (list) {
    var self = this, it = (list || [])[0], e = this.apEl;
    if (e && (!it || e.id0 !== it.id)) { e.parentNode.removeChild(e); this.apEl = e = null; }
    if (!it || this.opts.edit) return;
    if (!e) {
      if (this.restMode) this.rest(null);
      this.touched = Date.now();
      e = this.apEl = el('div', 'apr', '<div class="apb"><div class="row aph"><span class="corb">' + icon(G.claude) + '</span><div class="grow"><b class="ell">' + esc(it.project) + '</b><span class="ell">' + esc(it.tool) + (it.note ? ' · ' + esc(it.note) : '') + '</span></div><i class="apn"></i></div>' +
        '<pre dir="auto">' + esc(it.detail) + '</pre><div class="row apk"><span class="apx press">Deny</span><span class="apy press">Allow once</span></div></div>');
      if (this.kind === 'phone') {
        var risk = riskOf(String(it.detail || ''));
        this.dim(false);
        e.className = 'apr' + (risk ? ' risk' : '');
        q(e, '.apb').className = 'apb gl';
        q(e, '.aph .grow').innerHTML = '<b class="ell">Allow Claude to run this?</b><span class="ell">' + esc(it.project) + ', ' + esc(it.tool) + (it.note ? ' · ' + esc(it.note) : '') + '</span>';
        q(e, '.apy').textContent = 'Allow Once'; lively(q(e, '.apx')); lively(q(e, '.apy'));
        if (risk) q(e, '.apb').insertBefore(el('div', 'wrn', icon(MARK.warn) + esc(risk)), q(e, '.apk'));
      }
      e.id0 = it.id; e.born = Date.now();
      each(['touchstart', 'touchmove', 'touchend', 'mousedown'], function (t) { e.addEventListener(t, function (x) { x.stopPropagation(); }); });
      var done = false, reply = function (ok) {
        // A finger already on its way to something else must not answer.
        if (done || Date.now() - e.born < 900) return;
        done = true; e.className += ' sent';
        api.post('/approval/answer', { id: it.id, ok: ok ? 1 : 0 }, function (s, t) {
          self.toast(s === 200 && /true/.test(t) ? (ok ? 'Allowed once' : 'Denied') : 'Too late: answer on the Mac');
          if (self.apEl === e) { self.apEl = null; if (self.kind === 'phone') { e.className += ' bye'; self.theme(); setTimeout(function () { if (e.parentNode) e.parentNode.removeChild(e); }, 320); } else e.parentNode.removeChild(e); }
          self.apDone = it.id; PD.refresh();
        });
      };
      tap(q(e, '.apx'), function () { reply(false); }); tap(q(e, '.apy'), function () { reply(true); });
    }
    q(e, '.apn').textContent = list.length > 1 ? '1 / ' + list.length : '';
    if (e.parentNode !== this.root) this.root.appendChild(e);
    this.theme();
  };
  // ---------- a meeting is about to start: five minutes before it, a sheet with the countdown and Join. Later puts it away until the
  // start; after that, for good. It leaves by itself ten minutes in, or when a Teams meeting is on.
  Deck.prototype.upcoming = function (d) {
    var self = this, e = this.jnEl, now = Date.now() + macTime.skew, put = this.jnLater = this.jnLater || {};
    if (this.kind !== 'phone' || this.opts.edit) return;
    // Teams' own "Join now" screen is open on the Mac: offer to go in from here, whatever the calendar says.
    var door = d.teamsReady && !d.locked && !d.teams ? { key: 'door-' + d.teamsReady, door: true, title: 'Ready to join', start: d.teamsReady, end: now + 1 } : null;
    var ev = door && put[door.key] !== 'gone' ? door : d.locked || d.teams ? null : find((d.agenda || {}).events || [], function (x) { return !x.allDay && !x.away && x.join && x.end > now && x.start - now < 15 * 6e4 && now - x.start < 10 * 6e4 && put[x.key] !== 'gone'; });
    var other = (this.soon || {}).key !== (ev || {}).key; this.soon = ev; if (other) this.status();
    function close() { var x = self.jnEl; self.jnEl = null; if (!x) return; x.className += ' bye'; setTimeout(function () { if (x.parentNode) x.parentNode.removeChild(x); }, 260); self.status(); }
    var show = ev && (ev.door || put[ev.key] === 'open' || ev.start - now < 5 * 6e4 && !(put[ev.key] === 'later' && ev.start > now));
    if (e && (!show || e.key0 !== ev.key)) { close(); e = null; }
    if (!show) return;
    if (!e) {
      this.touched = Date.now(); if (this.restMode) this.rest(null);
      e = this.jnEl = el('div', 'tms jns', '<div class="cd"><b class="num"></b><span></span></div><div class="grow"><b class="t ell">' + esc(ev.title) + '</b><span class="s num">' + (ev.door ? 'Teams · microphone and camera off' : esc(ev.join) + ' · ' + esc(hm(ev.start)) + ' – ' + esc(hm(ev.end))) + '</span></div><span class="jl press">Later</span><span class="jb press">Join</span>');
      e.key0 = ev.key; e.born = Date.now();
      each(['touchstart', 'touchmove', 'touchend', 'mousedown'], function (n) { e.addEventListener(n, function (x) { x.stopPropagation(); self.touched = Date.now(); }); });
      lively(q(e, '.jb')); lively(q(e, '.jl'));
      tap(q(e, '.jl'), function () { put[ev.key] = !ev.door && ev.start > Date.now() + macTime.skew ? 'later' : 'gone'; close(); });
      tap(q(e, '.jb'), function () { if (Date.now() - e.born < 700) return;
        if (ev.door) {
          if (/ wait/.test(e.className)) return; e.className += ' wait';
          api.post('/teams', { press: 'join' }, function (s, t) {
            var j = {}; try { j = JSON.parse(t); } catch (z) {} e.className = e.className.replace(/ wait/g, '');
            if (j.ok) { put[ev.key] = 'gone'; close(); } else deckToast(j.error === 'not-muted' ? 'Could not turn off the camera or microphone: join on the Mac' : 'Join on the Mac');
          });
          return;
        }
        joinMeeting(ev, function (ok) { if (ok) { put[ev.key] = 'gone'; self.soon = null; close(); } }); });
    }
    this.jnPaint = function () {
      if (ev.door) { q(e, '.cd').style.display = 'none'; return; }
      var left = ev.start - Date.now() - macTime.skew, late = left <= 0, m = late ? Math.floor(-left / 6e4) : Math.ceil(left / 6e4);
      q(e, '.cd b').textContent = !late && left < 6e4 ? Math.ceil(left / 1000) : late && !m ? 'Now' : m; q(e, '.cd span').textContent = !late && left < 6e4 ? 'sec' : late ? (m ? 'min ago' : '') : 'min';
      e.className = e.className.replace(/ live/g, '') + (late ? ' live' : '');
    };
    this.jnPaint();
    if (e.parentNode !== this.root) this.root.appendChild(e);
  };

  var BURST = '<svg viewBox="0 0 100 100" aria-hidden="true"><path fill="none" stroke="currentColor" stroke-width="7" stroke-linejoin="round" d="M22 14h56a12 12 0 0 1 12 12v36a12 12 0 0 1-12 12H50L30 90V74h-8a12 12 0 0 1-12-12V26a12 12 0 0 1 12-12z"/><path fill="none" stroke="currentColor" stroke-width="7" stroke-linecap="round" d="M40 36a10 10 0 1 1 14 9c-3 1.500-4 3-4 6"/><circle cx="50" cy="61" r="4.500" fill="currentColor"/></svg>';
  // ---------- a session's question. Each answer Claude offered is a button; a press sends it through the Claude app on the Mac.
  Deck.prototype.question = function (x) {
    var self = this, e = this.qsEl, k = x && x.question, busy = false;
    function close() { var n = self.qsEl; self.qsEl = null; if (!n) return; n.className += ' bye'; setTimeout(function () { if (n.parentNode) n.parentNode.removeChild(n); }, 260); }
    if (e) close(); if (!k || !k.ask || this.opts.edit) return;
    this.touched = Date.now();
    var ans = k.answers || [], can = find(ans, function (a) { return a.can; }), rtl = /[\u0590-\u05ff\u0600-\u06ff]/.test(k.ask);
    e = this.qsEl = el('div', 'tms qs' + (ans.length > 2 ? ' four' : ''), '<div class="ql"' + (/[\u0590-\u05ff]/.test(x.name) ? ' dir="rtl"' : '') + '><span class="qsp">' + BURST + '</span><b dir="auto">' + esc(x.name) + '</b><small>' + esc(ccWhere(x.cwd).split(' / ').pop()) + '</small></div>' +
      '<div class="qm"><div class="qt"><span class="qd press">Dismiss</span><span class="qo press">Open on Mac</span><span class="tmc press" aria-label="Close">' + icon('<path d="M6 6l12 12M18 6 6 18"/>') + '</span></div>' +
      '<div class="qb"' + (rtl ? ' dir="rtl"' : '') + '><p class="qa">' + esc(k.ask) + '</p>' + (k.recap ? '<p class="qr">' + esc(k.recap) + '</p>' : '') + '</div>' +
      '<div class="qg"' + (rtl ? ' dir="rtl"' : '') + '>' + (can ? ans.map(function (a, i) {
        return '<span class="qn' + (a.can ? ' press' : ' no') + (i === 0 && a.can ? ' first' : '') + '"><b dir="auto">' + esc(a.can ? a.label : 'On the Mac: ' + a.label.replace(/_/g, ' ')) + '</b>' + (a.line ? '<small dir="auto">' + esc(a.line) + '</small>' : '') + '</span>';
      }).join('') : '<span class="qn first press" data-open="1"><b>Answer on the Mac</b></span>') + '</div></div>');
    e.pid = x.pid; e.born = Date.now();
    each(['touchstart', 'touchmove', 'touchend', 'mousedown'], function (n) { e.addEventListener(n, function (v) { v.stopPropagation(); self.touched = Date.now(); }); });
    function press(node, fn) { lively(node); tap(node, function () { if (!busy && Date.now() - e.born > 600) fn(); }); }
    function open() { openSession(x, function (ok) { if (ok) close(); }); }
    tap(q(e, '.tmc'), close);
    press(q(e, '.qd'), function () { x.question = null; x.finished = 0; api.post('/session', { 'do': 'dismiss', pid: x.pid }, function () { ccNow.at = 0; }); close(); self.status(); });
    press(q(e, '.qo'), open);
    each(e.querySelectorAll('.qn'), function (n, i) {
      if (n.getAttribute('data-open')) { press(n, open); return; }
      if (!ans[i].can) return;
      press(n, function () {
        busy = true; e.busy = true; e.className += ' sending'; n.className += ' this';
        var b = q(n, 'b'), was = b.textContent, sm = q(n, 'small'); b.textContent = rtl ? 'שולח…' : 'Sending…'; if (sm) sm.style.visibility = 'hidden';
        api.post('/session', { 'do': 'answer', pid: x.pid, key: k.key, pick: i }, function (st, t) {
          var j = {}; try { j = JSON.parse(t); } catch (z) {}
          e.busy = false; ccNow.at = 0; self.touched = Date.now();
          if (j.ok) { b.textContent = rtl ? 'נשלח' : 'Sent'; n.className += ' ok'; e.className += ' sent'; x.question = null; x.status = 'busy'; setTimeout(function () { if (self.qsEl === e) close(); self.status(); }, 1100); return; }
          busy = false; e.className = e.className.replace(/ sending/g, ''); n.className = n.className.replace(/ this/g, ''); b.textContent = was; if (sm) sm.style.visibility = '';
          var m = q(e, '.qr') || q(e, '.qa'); m.className += ' bad';
          m.textContent = j.result === 'changed' ? 'This question was already answered or changed on the Mac.' : j.result === 'unsure' ? 'It was pressed, but the session did not start working. Check it on the Mac.' : 'Could not send it from here. Press Open on Mac and answer there.';
        });
      });
    });
    this.root.appendChild(e);
  };
  // The question went away on the Mac, or the Mac was locked.
  Deck.prototype.questionGone = function (locked) {
    var e = this.qsEl; if (!e) return;
    if (e.busy && !locked) return;   // it is being sent
    if (locked || !find((ccNow.data || {}).sessions || [], function (x) { return x.pid === e.pid && x.question; })) this.question(null);
  };

  // ---------- where the Mac's sound goes, and the AirPods' own settings
  function outName(n) { return String(n || '').trim().replace(/^\S+[’']s\s+/, '').replace(/^MacBook.* Speakers$/, 'Mac Speakers'); }
  var SOUND = { airpods: '<path d="M8.500 4a3.500 3.500 0 0 0-3.500 3.500C5 9.600 6.400 11 8 11v7a1.500 1.500 0 0 0 3 0V6.500A2.500 2.500 0 0 0 8.500 4zM15.500 4A3.500 3.500 0 0 1 19 7.500c0 2.100-1.400 3.500-3 3.500v7a1.500 1.500 0 0 1-3 0V6.500A2.500 2.500 0 0 1 15.500 4z"/>',
    mac: '<rect x="4" y="5" width="16" height="11" rx="1.800"/><path d="M2 19h20"/>', screen: '<rect x="3" y="4" width="18" height="12" rx="1.800"/><path d="M9 20h6M12 16v4"/>' };
  function soundIcon(n) { return icon(/airpods|headphone|buds/i.test(n) ? SOUND.airpods : /^MacBook|^Mac Sp/i.test(n) ? SOUND.mac : /speaker|homepod|חדר/i.test(n) ? G.audioout : SOUND.screen); }
  // Which cable each monitor shows. Each monitor is asked what it has. The sheet and the widget show the same list.
  var monIn = { mons: null, silent: 0, busy: '', at: 0, note: '', views: [] };
  function monPaint() { monIn.views = monIn.views.filter(function (v) { var on = document.documentElement.contains(v.box); v.seen = v.seen || on; return on || !v.seen; }); each(monIn.views, function (v) { v.paint(); }); }
  // A monitor that changes its input says nothing for some seconds, or still names the old one: until then it stays in the list and is asked again.
  function monLoad(want, tries) {
    if (!want && monIn.busy) return;
    monIn.at = Date.now();
    api.json('/inputs', '', function (j) {
      if (want ? monIn.want !== want : monIn.want) return;   // a newer switch, or one that is being checked
      var m = want && find(j && j.monitors || [], function (x) { return x.id === want.id; }), there = m && !m.quiet && m.now === want.now;
      if (want && !there && tries > 0) { setTimeout(function () { if (monIn.want === want) monLoad(want, tries - 1); }, 2000); return; }
      monIn.want = null; monIn.at = Date.now();
      if (j) { monIn.mons = j.monitors || []; monIn.silent = j.silent || 0; } else if (!monIn.mons) monIn.mons = [];
      if (want && m && !m.quiet && !there) monIn.note = 'The monitor did not switch';
      monPaint();
    });
  }
  function monGo(m, i) {
    if (monIn.busy) return; monIn.busy = m.id + '/' + i.id; monIn.note = ''; monIn.want = null; monPaint();
    api.post('/inputs', { monitor: m.id, input: i.id }, function (s, t) {
      var j = {}; try { j = JSON.parse(t); } catch (x) {}
      monIn.busy = '';
      if (!j.ok) { monIn.note = j.error === 'gone' ? 'This monitor is not connected now' : 'The monitor did not switch'; monPaint(); return; }
      // What it shows now is asked again: some monitors accept the request and do nothing.
      var want = monIn.want = { id: m.id, now: i.id }; each(monIn.mons || [], function (x) { if (x.id === m.id) x.now = i.id; }); monPaint();
      setTimeout(function () { if (monIn.want === want) monLoad(want, 5); }, 2500);
    });
  }
  function monView(box, note, still) {
    var was = null;
    function paint() {
      var mons = monIn.mons, h = !mons ? '<div class="sdn">Asking the monitors…</div>' : !mons.length ? '<div class="sdn">No monitor answered.<br>Turn on DDC/CI in the monitor’s own menu. Some docks and adapters don’t pass it on: then connect the monitor directly.</div>' :
        mons.map(function (m) { return '<div class="sds"><b>' + esc(m.name) + (m.quiet ? ' <i>doesn’t answer right now</i>' : '') + '</b><div>' + m.inputs.map(function (i) { return '<span class="press' + (i.id === m.now ? ' on' : '') + (monIn.busy === m.id + '/' + i.id ? ' wait' : '') + '">' + esc(i.name) + '</span>'; }).join('') + '</div></div>'; }).join('') +
        (monIn.silent ? '<div class="inn">' + (monIn.silent === 1 ? 'One monitor doesn’t answer.' : monIn.silent + ' monitors don’t answer.') + '</div>' : '');
      if (note) note.textContent = monIn.note;
      if (h === was) return; was = h; box.innerHTML = h; if (still) return;
      var spans = box.querySelectorAll('.sds span'), n = 0;
      each(mons || [], function (m) { each(m.inputs, function (i) { (function (s) { tap(s, function () { if (i.id !== m.now) monGo(m, i); }); })(spans[n++]); }); });
    }
    monIn.views.push({ box: box, paint: paint }); paint();
  }
  W.inputs = function (e, s, ctx) {
    e.innerHTML = '<div class="inh"><h3>Monitor Input</h3><span class="s"></span></div><div class="inb"></div>';
    monView(q(e, '.inb'), q(e, '.s'), ctx.edit);
    function look() { if (Date.now() - monIn.at > (monIn.mons && monIn.mons.length ? 60000 : 20000)) monLoad(); }   // someone may use the monitor's own buttons
    look(); return { update: look };
  };
  Deck.prototype.inputSheet = function () {
    var self = this, e = this.inEl;
    function close() { var n = self.inEl; self.inEl = null; if (!n) return; n.className += ' bye'; setTimeout(function () { if (n.parentNode) n.parentNode.removeChild(n); }, 260); }
    if (e) { close(); return; }
    this.touched = Date.now(); monIn.note = '';
    e = this.inEl = el('div', 'tms sd', '<div class="tmh"><b>Monitor Input</b><span class="tmt"></span><span class="tmc press" aria-label="Close">' + icon('<path d="M6 6l12 12M18 6 6 18"/>') + '</span></div><div class="inb"></div>');
    each(['touchstart', 'touchmove', 'touchend', 'mousedown', 'wheel'], function (n) { e.addEventListener(n, function (v) { v.stopPropagation(); self.touched = Date.now(); }); });
    tap(q(e, '.tmc'), close);
    monView(q(e, '.inb'), q(e, '.tmt')); monLoad();
    this.root.appendChild(e);
  };
  Deck.prototype.soundSheet = function () {
    var self = this, e = this.sdEl, st = { devices: null, outputs: [], busy: '' };
    function close() { var n = self.sdEl; self.sdEl = null; if (!n) return; n.className += ' bye'; setTimeout(function () { if (n.parentNode) n.parentNode.removeChild(n); }, 260); }
    if (e) { close(); return; }
    this.touched = Date.now();
    e = this.sdEl = el('div', 'tms sd', '<div class="tmh"><b>Sound</b><span class="tmt"></span><span class="tmc press" aria-label="Close">' + icon('<path d="M6 6l12 12M18 6 6 18"/>') + '</span></div><div class="sdb"><div class="sdl"></div><div class="sdr"></div></div>');
    each(['touchstart', 'touchmove', 'touchend', 'mousedown', 'wheel'], function (n) { e.addEventListener(n, function (v) { v.stopPropagation(); self.touched = Date.now(); }); });
    tap(q(e, '.tmc'), close);
    function got(j) { if (j.devices) st.devices = j.devices; if (j.outputs) st.outputs = j.outputs; }
    function send(device, section, option) {
      if (st.busy) return; st.busy = device + '/' + section + '/' + option; paint();
      api.post('/sound', { device: device, section: section, option: option }, function (s, t) {
        var j = {}; try { j = JSON.parse(t); } catch (x) {}
        st.busy = ''; got(j); if (self.sdEl !== e) return;
        q(e, '.tmt').textContent = j.ok ? '' : j.error === 'busy' ? 'Close Control Center on the Mac first' : j.error === 'gone' ? outName(device) + ' is not available now' : 'The Mac did not switch';
        if (j.ok && !section && !j.devices) full(); else paint();   // the settings belong to the output in use
        PD.refresh();
      });
    }
    function rows() {   // CoreAudio knows the connected outputs at once; the menu adds the others
      var list = (st.devices || []).map(function (d) { return { name: d.name, on: d.on, detail: d.detail, sections: d.sections }; });
      each(st.outputs, function (o) { var d = find(list, function (x) { return x.name.trim() === o.name.trim(); }); if (d) d.on = o.on; else list.push({ name: o.name, on: o.on, detail: '', sections: [] }); });
      if (find(st.outputs, function (o) { return o.on; })) each(list, function (d) { if (!find(st.outputs, function (o) { return o.name.trim() === d.name.trim(); })) d.on = false; });
      function rank(d) { return /airpods/i.test(d.name) ? 0 : /^MacBook/.test(d.name) ? 1 : 2; }
      return list.sort(function (a, b) { return rank(a) - rank(b); });
    }
    function paint() {
      if (self.sdEl !== e) return;
      var list = rows(), cur = find(list, function (d) { return d.on; }), l = q(e, '.sdl'), r = q(e, '.sdr');
      l.innerHTML = list.map(function (d) {
        var p = /^(\d+)%(?:, (\d+)%)?/.exec(d.detail || '');
        return '<div class="sdo press' + (d.on ? ' on' : '') + (st.busy === d.name + '//' ? ' wait' : '') + '"><span>' + soundIcon(d.name) + '</span><div><b class="ell">' + esc(outName(d.name)) + '</b>' + (p ? '<small class="num">' + p[1] + '%' + (p[2] ? ', case ' + p[2] + '%' : '') + '</small>' : '') + '</div></div>';
      }).join('');
      each(l.querySelectorAll('.sdo'), function (n, i) { tap(n, function () { if (!list[i].on) send(list[i].name, '', ''); }); });
      var ss = cur && cur.sections || [];
      r.innerHTML = ss.length ? ss.map(function (s) {
        return '<div class="sds"><b>' + esc(s.name) + '</b><div>' + s.options.map(function (o) { return '<span class="press' + (o.on ? ' on' : '') + (st.busy === cur.name + '/' + s.name + '/' + o.name ? ' wait' : '') + '">' + esc(o.name) + '</span>'; }).join('') + '</div></div>';
      }).join('') : '<div class="sdn">' + (!st.devices ? 'Reading the Mac’s Sound menu…' : cur && /airpods/i.test(cur.name) ? 'The AirPods offer no settings right now' : 'Listening modes appear here when the sound is in your AirPods') + '</div>';
      var spans = r.querySelectorAll('.sds span'), i = 0;
      each(ss, function (s) { each(s.options, function (o) { (function (n) { tap(n, function () { if (!o.on) send(cur.name, s.name, o.name); }); })(spans[i++]); }); });
    }
    function full() { api.json('/sound', 'full=1', function (j) { if (!j) { st.devices = st.devices || []; } else { got(j); if (!j.ok) { st.devices = st.devices || []; q(e, '.tmt').textContent = j.error === 'busy' ? 'Close Control Center on the Mac first' : 'Could not read the Sound menu'; } } paint(); }); }
    paint(); api.json('/sound', '', function (j) { if (j) { got(j); paint(); } full(); });
    this.root.appendChild(e);
  };

  // Centers what is really drawn, not the line box: browsers place this font differently inside its line.
  function inkCenter(d) {
    var u = document.createElement('u'), c = document.createElement('canvas').getContext('2d'), cs = root.getComputedStyle(d), m;
    d.style.webkitTransform = d.style.transform = 'translateZ(0)';
    u.style.cssText = 'display:inline-block;width:0;height:0'; d.appendChild(u); var base = u.offsetTop; d.removeChild(u);
    c.font = cs.fontWeight + ' ' + cs.fontSize + ' ' + cs.fontFamily; m = c.measureText('0'); if (!m.actualBoundingBoxAscent) return;
    d.style.webkitTransform = d.style.transform = 'translate3d(0,' + Math.round(d.offsetHeight / 2 - base + (m.actualBoundingBoxAscent - m.actualBoundingBoxDescent) / 2) + 'px,0)';
  }
  // ---------- the timer over the whole screen: large digits and a thin line. Without a timer it offers lengths.
  var LENGTHS = [5, 10, 15, 20, 25, 30, 45, 60];
  Deck.prototype.timerScreen = function (choose) {
    var self = this, e = this.tfEl, want = timer.state ? 'on' : choose ? 'pick' : '';
    if (this.kind !== 'phone' || this.opts.edit) return;
    if (timer.state && this.tfAway) want = '';
    if (e && e.mode !== want) { this.tfEl = null; e.className += ' bye'; (function (x) { setTimeout(function () { if (x.parentNode) x.parentNode.removeChild(x); }, 300); })(e); e = null; }
    if (!want) return;
    if (!e) {
      if (this.restMode) this.rest(null); this.touched = Date.now();
      e = this.tfEl = el('div', 'tf ' + want, want === 'pick'
        ? '<div class="tfh"><b>Timer</b><span class="tmc press" aria-label="Close">' + icon('<path d="M6 6l12 12M18 6 6 18"/>') + '</span></div><div class="tfg">' + LENGTHS.map(function (m) { return '<span class="tfl press"><b class="num">' + m + '</b><small>min</small></span>'; }).join('') + '</div>'
        : '<div class="tfg2"><div class="tfd"></div><div class="tff"><i></i></div></div><div class="tfs num"></div><div class="tfk"><span class="k1 press">Hide</span><span class="k2 press"></span><span class="k3 press"></span></div>');
      e.mode = want; e.touch = Date.now();
      each(['touchstart', 'touchmove', 'touchend', 'mousedown'], function (n) { e.addEventListener(n, function (v) { v.stopPropagation(); self.touched = Date.now(); }); });
      if (want === 'pick') {
        tap(q(e, '.tmc'), function () { self.timerScreen(); });
        each(e.querySelectorAll('.tfl'), function (n, i) {
          lively(n); tap(n, function () { timer.min = LENGTHS[i]; self.tfAway = false; timer.act('start', LENGTHS[i]); });
        });
      } else {
        // The buttons fade while nobody touches the screen; the first touch only brings them back.
        var shown = function () { return !/ calm\b/.test(e.className); }, on = function (c, fn) { lively(q(e, c)); tap(q(e, c), function () { if (e.woke) return; e.touch = Date.now(); fn(); self.timerPaint(); }); };
        e.addEventListener('touchstart', function () { e.woke = !shown(); e.touch = Date.now(); self.timerPaint(); }, true);
        e.addEventListener('mousedown', function () { e.touch = Date.now(); e.woke = false; self.timerPaint(); }, true);
        on('.k1', function () { self.tfAway = true; self.timerScreen(); self.status(); deckToast('Tap the time to bring it back'); });
        on('.k2', function () { if (timer.state === 'done') { timer.hold = 0; timer.act('start', 5); } else timer.toggle(); });
        on('.k3', function () { timer.act('stop'); });
      }
      this.root.appendChild(e);
    }
    this.timerPaint();
  };
  Deck.prototype.timerPaint = function () {
    var e = this.tfEl; if (!e || e.mode !== 'on') return;
    var self = this, exact = timer.remaining(); clearTimeout(e.next);
    if (timer.run && exact > 0) e.next = setTimeout(function () { if (self.tfEl === e) self.timerPaint(); }, (exact * 1000 + 500) % 1000 + 6);   // on the second, whatever the page's own beat
    var left = timer.shown(), h = Math.floor(left / 3600), t = (h ? h + ':' + ('0' + Math.floor(left % 3600 / 60)).slice(-2) : Math.floor(left / 60)) + ':' + ('0' + left % 60).slice(-2), over = timer.state === 'done';
    if (over) t = '0:00';
    if (t !== e.text) {
      if ((e.text || '').length !== t.length) { q(e, '.tfd').innerHTML = t.split('').map(function (c) { return '<i class="' + (c === ':' ? 'co' : '') + '"></i>'; }).join(''); q(e, '.tfd').className = 'tfd' + (t.length > 5 ? ' long' : ''); e.text = ''; }
      each(e.querySelectorAll('.tfd i'), function (n, i) { if ((e.text || '').charAt(i) !== t.charAt(i)) n.textContent = t.charAt(i); });
      if (!e.text) inkCenter(q(e, '.tfd'));
      e.text = t;
    }
    var line = over ? 'Time is up' : timer.state === 'paused' ? 'Paused' : 'Until ' + hm(Date.now() + macTime.skew + left * 1000) + (timer.clock ? '' : ' · not in Clock');
    if (line !== e.line) { e.line = line; q(e, '.tfs').textContent = line; }
    var k2 = over ? '5 more min' : timer.run ? 'Pause' : 'Resume', k3 = over ? 'Done' : 'Cancel';
    if (k2 !== e.k2) { e.k2 = k2; q(e, '.k2').textContent = k2; q(e, '.k3').textContent = k3; }
    q(e, '.tff i').style.width = (over ? 0 : Math.max(0, Math.min(100, left / timer.total * 100))).toFixed(2) + '%';
    e.className = 'tf on' + (over ? ' over' : timer.run ? '' : ' held') + (timer.run && Date.now() - e.touch > 6000 ? ' calm' : '');
  };

  // ---------- a Teams meeting: its controls come up by themselves, and go when it ends. Put away, they wait in the bar.
  Deck.prototype.meeting = function (t) {
    var self = this, e = this.tmEl;
    if (this.kind !== 'phone' || this.opts.edit) return;
    if (!t) { if (e) close(); this.tmAway = null; if (this.tm) { this.tm = null; this.status(); } return; }
    var isNew = !this.tm; this.tm = t;
    if (isNew) { this.touched = Date.now(); if (this.restMode) this.rest(null); this.status(); }
    if (this.tmAway === t.since) return;
    var kindOf = (t.app || '') + (t.app ? (t.has || []).join() : '');
    if (e && e.kindOf !== kindOf) { if (e.parentNode) e.parentNode.removeChild(e); e = this.tmEl = null; }   // another program's call
    function close() { var x = self.tmEl; self.tmEl = null; if (!x) return; x.className += ' bye'; setTimeout(function () { if (x.parentNode) x.parentNode.removeChild(x); }, 260); }
    if (!e) {
      e = this.tmEl = el('div', 'tms', '<div class="tmh"><b>' + (t.app ? esc(t.app) + ' call' : 'Teams meeting') + '</b><span class="tmn ell"></span><span class="num tmt"></span><i class="tmc press" aria-label="Put away">' + icon(G.chevdown || '<path d="M5 9l7 7 7-7"/>') + '</i></div><div class="tmb"></div>');
      each(['touchstart', 'touchmove', 'touchend', 'mousedown'], function (n) { e.addEventListener(n, function (x) { x.stopPropagation(); self.touched = Date.now(); }); });
      e.kindOf = kindOf;
      each([['mic', 'Mic'], ['deaf', 'Sound'], ['camera', 'Camera'], ['hand', 'Hand'], ['share', 'Sharing'], ['channel', 'Channel'], ['leave', 'Leave']], function (b) {
        if (t.app ? (t.has || []).indexOf(b[0]) < 0 : b[0] === 'deaf' || b[0] === 'channel') return;
        var n = el('div', 'tmk press k-' + b[0], '<span class="tmi"></span><b>' + b[1] + '</b><small></small>'); n.setAttribute('data-k', b[0]); lively(n);
        tap(n, function () { press(b[0], n); }); q(e, '.tmb').appendChild(n);
      });
      tap(q(e, '.tmc'), function () { self.tmAway = self.tm && self.tm.since; close(); self.status(); });
    }
    function channels() {   // the voice channels of the server this call is on
      var l = q(e, '.tml'); if (l) { l.parentNode.removeChild(l); e.className = e.className.replace(' list', ''); return; }
      l = el('div', 'tml', '<div class="empty">Loading…</div>'); e.appendChild(l); e.className += ' list';
      api.json('/channels', '', function (j) {
        if (!l.parentNode) return;
        l.innerHTML = j && j.ok && j.channels.length ? '' : '<div class="empty">No other channels</div>';
        each((j && j.ok && j.channels) || [], function (c) {
          var r = el('div', 'tmv' + (c.id === j.now ? ' on' : ''), '<span class="ell">' + esc(c.name) + '</span>' + (c.id === j.now ? '<small>You are here</small>' : '')), sy = 0, far = false; l.appendChild(r);
          r.addEventListener('touchstart', function (x) { sy = x.touches[0].clientY; far = false; }); r.addEventListener('touchmove', function (x) { if (Math.abs(x.touches[0].clientY - sy) > 8) far = true; });
          function go() {
            if (far) return; if (c.id === j.now) { channels(); return; }
            r.className += ' wait'; api.post('/channels', { id: c.id }, function (s, x) {
              var a = {}; try { a = JSON.parse(x); } catch (z) {}
              if (!a.ok) { r.className = 'tmv'; deckToast('Could not move there'); return; }
              if (a.teams) { self.tm = a.teams; self.tmAt = Date.now(); } if (self.tmEl === e) { channels(); paint(); }
            });
          }
          r.addEventListener('touchend', function (x) { x.preventDefault(); go(); }); r.addEventListener('click', go);
        });
      });
    }
    function press(k, n) {
      if (k === 'channel') { channels(); return; }
      if (k === 'share' && !self.tm.share) { deckToast('Start sharing on the Mac'); return; }
      // Leaving can't be undone: the second press within three seconds does it.
      if (k === 'leave' && !(e.sure > Date.now())) { e.sure = Date.now() + 3000; paint(); setTimeout(function () { if (self.tmEl === e) paint(); }, 3100); return; }
      n.className += ' wait';
      api.post('/teams', { press: k }, function (s, x) {
        var j = {}; try { j = JSON.parse(x); } catch (z) {}
        n.className = n.className.replace(/ wait/g, '');
        if (!j.ok) deckToast((t.app || 'Teams') + ' did not take it'); else if (k === 'leave') { self.tmAway = self.tm && self.tm.since; close(); } else if (j.teams) { self.tm = j.teams; self.tmAt = Date.now(); paint(); }
      });
    }
    function paint() {
      var t = self.tm || {}, sure = e.sure > Date.now();
      each(e.querySelectorAll('.tmk'), function (n) {
        var k = n.getAttribute('data-k'), v = t[k], bad = k === 'leave' || (k === 'mic' || k === 'camera') && v === false || k === 'deaf' && v, on = k === 'hand' && v || k === 'share' && v;
        var g = k === 'mic' ? (v === false ? 'micoff' : 'mic') : k === 'camera' ? (v === false ? 'camoff' : 'cam') : k === 'hand' ? 'hand' : k === 'share' ? 'unshare' : k === 'deaf' ? (v ? 'deaf' : 'headphones') : k === 'channel' ? 'channel' : 'hangup';
        var h = icon(G[g] || G.cam), i = q(n, '.tmi'); if (n.gl !== g) { n.gl = g; i.innerHTML = h; }
        q(n, 'small').textContent = k === 'leave' ? (sure ? 'Press again' : t.app ? 'Call' : 'Meeting') : k === 'deaf' ? (v ? 'Deafened' : 'On') : k === 'channel' ? 'Move' : k === 'mic' ? (v === undefined ? '' : v ? 'On' : 'Muted') : k === 'camera' ? (v === undefined ? '' : v ? 'On' : 'Off') : k === 'hand' ? (v ? 'Raised' : 'Down') : v ? 'Press to stop' : 'Off';
        n.className = 'tmk press lively k-' + k + (bad ? ' bad' : '') + (on ? ' on' : '') + (k === 'share' && !v ? ' idle' : '') + (k === 'leave' && sure ? ' sure' : '') + (/ wait/.test(n.className) ? ' wait' : '');
      });
      q(e, '.tmn').textContent = t.channel || '';
      q(e, '.tmt').textContent = t.since ? mmss((Date.now() + macTime.skew - t.since) / 1000) : '';
    }
    this.tmPaint = paint;
    if (e.parentNode !== this.root) this.root.appendChild(e);
    if (!(this.tmAt > Date.now() - 1200)) paint();
  };
  Deck.prototype.restTick = function () {
    if (this.opts.edit) return;
    this.dimTick(); if (this.statEl && timer.run) this.status();
    this.timerPaint(); if (this.tfEl && this.tfEl.mode === 'pick' && Date.now() - this.touched > 60000) this.timerScreen();
    if (this.sleepEl && !this.waking) drawClock(this.sleepEl, this.failed ? 'No answer. Tap to try again' : 'Mac asleep · tap to wake', this);
    if (this.restMode === 'clock') { drawClock(this.restEl, '', this); return; }
    if (this.tmEl && this.tmPaint) this.tmPaint();
    if (this.jnEl && this.jnPaint) this.jnPaint();
    if (this.sdEl && Date.now() - this.touched > 60000) this.soundSheet();
    if (this.inEl && Date.now() - this.touched > 60000) this.inputSheet();
    if (this.tfEl || this.jnEl || this.tmEl || this.apEl || this.restMode || this.sleepEl || this.arranging || this.talkEl || this.waEl) return;
    if (Date.now() - (this.touched || (this.touched = Date.now())) > (this.isLocked ? Math.min(30000, REST_AFTER) : REST_AFTER)) this.rest('clock');
  };
  Deck.prototype.sleep = function (d, status) {
    this.missed = status === 200 ? 0 : (this.missed || 0) + 1;
    var away = this.missed >= LOST;
    if (d.asleep || away) { this.away = away; this.showSleep(); }
    else if (status === 200 && this.sleepEl) this.wokeUp();
  };
  Deck.prototype.showSleep = function () {
    var self = this;
    if (this.restMode === 'clock') this.rest(null);   // the sleep screen has the same clock
    if (!this.sleepEl) {
      this.sleepEl = el('div', 'zzz', '<div class="face">' + FACE + '<i>z</i><i>z</i><i>z</i></div><div class="say"></div>' + CLOCK);
      // The deck behind must not swipe or open menus.
      each(['touchstart', 'touchmove', 'touchend', 'mousedown'], function (t) { self.sleepEl.addEventListener(t, function (e) { e.stopPropagation(); }); });
      tap(this.sleepEl, function () { self.wake(); });
      if (this.kind === 'phone' && PD.other && !this.opts.edit) {   // the other computer may well be awake
        var o = el('div', 'zz-o', icon(PD.other.icon) + '<span>' + esc(PD.other.name) + '</span>');
        onTap(o, function () { PD.other.run(); }); this.sleepEl.appendChild(o);
      }
      this.waking = this.failed = false;
      this.root.appendChild(this.sleepEl);
    }
    this.drawSleep();
  };
  Deck.prototype.drawSleep = function () {
    var e = this.sleepEl, f = q(e, '.face'), n = Math.min(this.W, this.H) * .5;
    px(f, { width: n, height: n }); f.style.fontSize = Math.round(n * .15) + 'px';
    e.className = 'zzz' + (this.waking ? ' awake' : '');
    q(e, '.say').textContent = this.waking ? (this.away ? 'Calling your Mac…' : 'Waking up…') :
      this.failed ? (this.away ? 'Your Mac isn’t answering. Press a key on its keyboard, or tap to try again.' : 'The screen is still off. Tap to try again.') : 'Tap to wake';
  };
  Deck.prototype.wake = function () {
    if (this.waking) return;
    var self = this, until = Date.now() + TRY_FOR, busy = false;
    this.waking = true; this.failed = false; this.drawSleep();
    function ask() {
      if (Date.now() > until) { self.stopWaking(); self.failed = true; self.drawSleep(); return; }
      PD.refresh();
      if (busy) return;
      busy = true;
      api.req('POST', api.url('/control'), 'cmd=wake', function () { busy = false; }, null, 4000);
    }
    this.wakeTimer = setInterval(ask, 1500); ask();
  };
  Deck.prototype.stopWaking = function () { clearInterval(this.wakeTimer); this.waking = false; };
  Deck.prototype.wokeUp = function () {
    var e = this.sleepEl;
    this.stopWaking(); this.sleepEl = null; this.touched = Date.now();
    e.className = 'zzz awake bye';
    setTimeout(function () { if (e.parentNode) e.parentNode.removeChild(e); }, 700);
  };

  // ---------------------------------------------------------------- "Hey Claude": what is being said. A tap stops it.
  Deck.prototype.voice = function (v) {
    var self = this, e = this.heyEl, on = v && v.on && v.state !== 'idle';
    if (!on) {
      if (e) { if (e.parentNode) e.parentNode.removeChild(e); this.heyEl = null; clearInterval(this.heyTimer); }
      return;
    }
    if (!e) {
      e = this.heyEl = el('div', '', '<span class="orb">' + icon(G.claude) + '</span><div class="txt"><b></b><span></span></div>');
      each(['touchstart', 'touchmove', 'touchend', 'mousedown'], function (t) { e.addEventListener(t, function (x) { x.stopPropagation(); }); });
      tap(e, function () { api.post('/voice', { cmd: 'stop' }, PD.refresh); });
      this.heyTimer = setInterval(PD.refresh, 700);
    }
    if (e.parentNode !== this.root) this.root.appendChild(e);
    e.className = 'hey ' + v.state;
    q(e, 'b').textContent = { listening: 'Listening…', thinking: 'Thinking…', speaking: 'Claude', asking: 'Yes or no?' }[v.state] || 'Claude';
    q(e, '.txt span').textContent = v.state === 'speaking' || v.state === 'asking' ? v.answer : v.heard || 'Say something, in English or Spanish';
  };

  // ---------------------------------------------------------------- edit mode (Command Center)
  Deck.prototype.bindEdit = function () {
    var self = this, r = this.root;
    r.onclick = function (e) {
      var n = closest(e.target, 'data-i', r);
      if (self.opts.onSelect) self.opts.onSelect(n ? n.getAttribute('data-zone') : null, n ? +n.getAttribute('data-i') : -1);
    };
  };

  // ---------------------------------------------------------------- live data
  // Polls /stats; reloads the layout when the Command Center saves a new one.
  PD.live = {
    listeners: [], layoutVersion: null, dev: null, page: 0, timer: null,
    start: function (dev, interval) {
      PD.live.dev = dev;
      PD.refresh();
      PD.live.timer = setInterval(PD.refresh, interval || 2000);
      setInterval(function () { each(PD.live.listeners, function (l) { if (l.tick) l.tick(); }); }, 1000);
    },
    on: function (l) { PD.live.listeners.push(l); }
  };
  PD.refresh = function () {
    if (PD.live.asking) return;   // a sleeping Mac answers nothing: don't pile up requests
    PD.live.asking = true;
    var began = Date.now();
    var L = PD.live, extra = 'full=1' + (L.dev ? '&dev=' + L.dev + '&page=' + L.page + '&w=' + (root.innerWidth || 0) + '&h=' + (root.innerHeight || 0) + '&t=' + PD.timeParts(PD.macDate()).time + '&skew=' + Math.round(macTime.skew) + '&zone=' + macTime.zone : '');
    api.req('GET', api.url('/stats', extra), null, function (s, text) {
      L.asking = false;
      var d = {};
      if (s === 200) { try { d = JSON.parse(text); } catch (e) {} }
      if (s === 200 && musicNow.at > began) d.music = PD.data.music;   // this answer is older than what we already know
      PD.data = d;
      if (s === 200) PD.setMacTime(d.now, d.zone);
      if (s === 200 && L.layoutVersion !== null && d.layout !== L.layoutVersion) each(L.listeners, function (l) { if (l.layoutChanged) l.layoutChanged(d.layout); });
      if (s === 200) L.layoutVersion = d.layout;
      each(L.listeners, function (l) { if (l.data) l.data(d, s); });
    }, null, 6000);
  };
  PD.loadProjects = function (cb) { api.json('/projects', '', function (j) { PD.projects = j || []; if (cb) cb(); }); };
  PD.loadLauncher = function (cb) {
    api.json('/launcher', '', function (j) { if (j) PD.launcher = { selected: j.selected || [], all: j.all || [] }; if (cb) cb(!!j); });
  };
  PD.loadLayout = function (cb) {
    api.json('/layout', '', function (j, s) { cb(PD.upgradeGrid(j && j.devices ? PD.normalize(j) : PD.defaultLayout(PD.launcher)), s); });
  };
  // Fill in anything an older or hand-edited layout is missing.
  PD.normalize = function (L) {
    var def = PD.defaultLayout(PD.launcher);
    each(['theme', 'wallpaper', 'accent', 'glass', 'notifications'], function (k) { if (L[k] === undefined) L[k] = def[k]; });
    // Until now the iPhone always followed the music and stayed white, whatever was saved: the values nobody chose become just that.
    if (!L.wallV) { L.wallV = 1; if (L.wallpaper === 'graphite') L.wallpaper = 'music'; if (L.accent === '#6D8A6C') L.accent = 'auto'; }
    for (var k in def.devices) {
      var d = L.devices[k];
      if (!d || !d.pages || !d.pages.length) { L.devices[k] = def.devices[k]; continue; }
      if (!d.density) d.density = 'compact';
      if (!d.dock) d.dock = { on: false, items: [] };
      each(d.pages, function (p) { if (!p.id) p.id = uid(); if (!p.items) p.items = []; if (p.icon && !G[p.icon]) p.icon = PD.iconName(p.icon); });
    }
    return L;
  };

  // ---------------------------------------------------------------- device boot (index.html)
  PD.detect = function () {
    var m = /device=(classic|phone|tablet)/.exec(location.search);
    if (m) return m[1];
    if (!PD.modern) return 'classic';
    var tablet = navigator.maxTouchPoints > 1 && /Macintosh|iPad/.test(navigator.userAgent) && Math.min(screen.width, screen.height) >= 700;
    return tablet || /ipad/.test(location.pathname) ? 'tablet' : 'phone';
  };

  // Device script errors go to the Mac's log (~/.redeck/log.txt), so problems on a phone or iPad can be diagnosed.
  PD.diag = function (kind, msg) {
    if (!api.token) return;
    try { api.post('/clientlog', { dev: kind, msg: 'diag: ' + msg, at: '', ua: navigator.userAgent.slice(0, 120) }); } catch (e) {}
  };
  PD.reportErrors = function (kind) {
    var sent = 0;
    root.addEventListener('unhandledrejection', function (e) { PD.diag(kind, 'unhandled rejection ' + (e.reason && e.reason.message)); });
    root.addEventListener('pagehide', function () { PD.diag(kind, 'pagehide'); });
    root.onerror = function (msg, src, line, col) {
      if (sent++ > 5 || !api.token) return;
      try { api.post('/clientlog', { dev: kind, msg: String(msg).slice(0, 300), at: (src || '').split('/').pop() + ':' + line + ':' + col, ua: navigator.userAgent.slice(0, 120) }); } catch (e) {}
    };
  };
  // ---------------------------------------------------------------- the Windows PC, next to this Mac
  // Its own Redeck draws its deck in a frame over this one. The Mac passes nothing on: the phone talks to the PC itself.
  // The frame goes away with the button, so the PC only counts this phone as watching while it is.
  PD.WINLOGO = '<path fill="currentColor" stroke="none" d="M3 5.1l7.6-1.1v7.5H3zM11.6 3.9L21 2.5v9H11.6zM3 12.5h7.6V20L3 18.9zM11.6 12.5H21v9l-9.4-1.4z"/>';
  PD.windowsPC = function () {
    var frame = null, sheet = null, watch = null, PORT = 8190;
    function origin() { return 'https://' + store('win-host') + ':' + PORT; }
    function tell(m) { if (frame) frame.contentWindow.postMessage(m, origin()); }
    /** A name or address as typed → the host, or null. Only names and addresses of a home network. */
    PD.winHost = function (v) {
      v = String(v || '').trim().toLowerCase().replace(/^https?:\/\//, '').replace(/[:\/].*$/, '').replace(/\.$/, '');
      if (/^(10\.\d{1,3}|192\.168|172\.(1[6-9]|2\d|3[01])|169\.254)\.\d{1,3}\.\d{1,3}$/.test(v) || v === 'localhost') return v;
      return /^[a-z0-9-]{1,63}(\.local)?$/.test(v) && !/^\d+$/.test(v) ? v.replace(/\.local$/, '') + '.local' : null;
    };
    function reach(cb) {   // also fails when this phone does not trust the PC's certificate yet
      var over = false, end = function (ok) { if (!over) { over = true; cb(ok); } };
      if (!root.fetch) { end(false); return; }
      setTimeout(function () { end(false); }, 6000);
      fetch(origin() + '/icon.svg', { mode: 'no-cors', cache: 'no-store' }).then(function () { end(true); }, function () { end(false); });
    }
    function shut() { if (sheet) { var a = document.activeElement; if (a && sheet.contains(a)) a.blur(); document.body.removeChild(sheet); sheet = null; } }
    function show(html) {
      shut(); sheet = el('div', 'pcs', '<div class="pcs-in">' + html + '</div>'); document.body.appendChild(sheet);
      var x = q(sheet, '.pcs-x'); if (x) tap(x, shut);
    }
    function ask(bad) {
      show('<h1>Your Windows PC</h1><p>In Redeck on the PC, choose <b>Add Phone</b>. Type the name shown there.' + (store('win-host') ? ' Leave it empty to take the Windows button away.' : '') + '</p>' +
        '<input class="pcs-t" placeholder="my-pc.local" autocapitalize="none" autocorrect="off" autocomplete="off" spellcheck="false"><p class="pcs-bad"></p>' +
        '<div class="pcs-b"><span class="pcs-x">Cancel</span><span class="pcs-ok">Continue</span></div>');
      var t = q(sheet, '.pcs-t'); t.value = store('win-host') || ''; q(sheet, '.pcs-bad').textContent = bad || '';
      function ok() {
        if (!t.value.trim() && store('win-host')) { store('win-host', ''); store('win-code', ''); shut(); offer(); return; }   // no name: no button
        var h = PD.winHost(t.value); if (!h) { q(sheet, '.pcs-bad').textContent = 'That is not a name or address on your Wi-Fi.'; return; }
        if (h !== store('win-host')) store('win-code', '');
        store('win-host', h); offer(); open();
      }
      tap(q(sheet, '.pcs-ok'), ok); t.addEventListener('keydown', function (e) { if (e.keyCode === 13) ok(); });
    }
    function missing() {
      show('<h1>Can’t open ' + esc(store('win-host')) + '</h1><p>Check that the PC is on, on the same Wi-Fi, and that Redeck runs on it.</p>' +
        '<p><b>First time on this phone?</b> Point the Camera at the code on the PC and follow the steps there. Then come back here.</p>' +
        '<div class="pcs-b"><span class="pcs-x">Close</span><span class="pcs-ch">Change name</span><span class="pcs-ok">Try again</span></div>');
      tap(q(sheet, '.pcs-ch'), function () { ask(); }); tap(q(sheet, '.pcs-ok'), open);
    }
    function open() {
      if (frame) return;
      if (!store('win-host')) { ask(); return; }
      show('<h1>Opening Windows…</h1><p class="pcs-bad"></p><div class="pcs-b"><span class="pcs-x">Cancel</span></div>');
      var mine = sheet; tap(q(mine, '.pcs-x'), close);
      reach(function (ok) {
        if (sheet !== mine) return;   // cancelled meanwhile
        if (!ok) { missing(); return; }
        frame = el('iframe', 'pcs-f'); frame.setAttribute('title', 'Windows'); frame.setAttribute('allow', 'screen-wake-lock');
        frame.src = origin() + '/' + (store('win-code') ? '#k=' + store('win-code') : '');
        document.body.appendChild(frame);   // the sheet stays until the PC's page has something to show
        setTimeout(function () { if (sheet === mine) q(mine, '.pcs-bad').textContent = 'Is the PC locked? Unlock it, and its deck appears here.'; }, 5000);
        watch = setInterval(news, 1000);
      });
    }
    function close() { shut(); if (!frame) return; clearInterval(watch); document.body.removeChild(frame); frame = null; PD.typingThere = false; PD.refit(); }
    function news() { tell({ redeck: 'dot', on: !!(PD.current && PD.current.apEl) }); }   // Claude waits for an answer on the Mac
    PD.onFit = function () { tell({ redeck: 'insets', insets: PD.safe }); };
    root.addEventListener('message', function (e) {
      if (!frame || e.source !== frame.contentWindow || e.origin !== origin() || !e.data) return;
      var m = e.data;
      if (m.redeck === 'ready') { PD.onFit(); news(); }
      else if (m.redeck === 'shown') shut();
      else if (m.redeck === 'back') close();
      else if (m.redeck === 'code' && /^([\w-]{43})?$/.test(m.code)) store('win-code', m.code);
      else if (m.redeck === 'typing') { PD.typingThere = !!m.on; if (!m.on) PD.refit(); }
    });
    // Only who has a PC gets the button. The first time it is in the gallery, under Controls.
    function offer() {
      var set = !!store('win-host'), was = PD.other; PD.other = set ? { name: 'Windows', icon: PD.WINLOGO, run: open } : null; PD.addPC = set ? null : function () { ask(); };
      if (!was !== !PD.other && PD.current) PD.current.render();
    }
    offer();
  };

  // The phone's screen stays on while the deck shows. The browser drops this whenever the page is hidden, and may refuse it before the
  // first touch, so it is asked for again. Without it (an old phone, or a page without encryption) Auto-Lock decides.
  PD.stayOn = function () {
    var lock = null, asking = false;
    function ask() {
      if (!navigator.wakeLock || document.hidden || asking || (lock && !lock.released)) return;
      asking = true; navigator.wakeLock.request('screen').then(function (l) { asking = false; lock = l; l.addEventListener('release', function () { setTimeout(ask, 500); }); }, function () { asking = false; });
    }
    each(['touchend', 'click'], function (t) { document.addEventListener(t, ask, true); }); document.addEventListener('visibilitychange', ask);
    setInterval(ask, 15000); ask();
  };

  PD.boot = function (host) {
    var m = /k=([a-z0-9]+)/.exec(location.hash);
    api.token = m ? m[1] : store('token');
    if (m) store('token', api.token);
    var kind = PD.detect(), p = PROFILES[kind], deck = PD.current = new Deck(host, kind, {});
    PD.reportErrors(kind); PD.stayOn();
    if (kind === 'phone' && root.devicePixelRatio > 2) PD.iconPx = 246;
    each(['touchstart', 'mousedown'], function (t) { document.addEventListener(t, function () { deck.touched = Date.now(); deck.dim(false); }, true); });
    var saved = parseInt(store('page-' + kind) || '0', 10);
    deck.page = isNaN(saved) ? 0 : saved;
    deck.opts.onPage = function (i) { PD.live.page = i; };
    var safe = el('div'); safe.style.cssText = 'position:fixed;left:0;top:0;visibility:hidden;pointer-events:none;padding:env(safe-area-inset-top) env(safe-area-inset-right) env(safe-area-inset-bottom) env(safe-area-inset-left)';
    document.body.appendChild(safe);

    // The deck is designed landscape-only. Phones: a 320pt-tall stage scaled to fit the safe area.
    // iPad: native pixels; a home-screen web app gets a viewport shorter than the screen, so use the screen.
    function fit() {
      var cs = root.getComputedStyle(safe), ins = { t: parseFloat(cs.paddingTop) || 0, r: parseFloat(cs.paddingRight) || 0, b: parseFloat(cs.paddingBottom) || 0, l: parseFloat(cs.paddingLeft) || 0 };
      if (PD.insets) ins = { t: PD.insets.t, r: PD.insets.r, b: PD.insets.b, l: PD.insets.l };   // inside another deck's page the phone reports none
      else PD.safe = ins;
      var iw = root.innerWidth, ih = root.innerHeight, at = document.activeElement;
      // The keyboard can make the page shorter. Redrawing then would close the field being typed in: wait until it is left.
      if (iw === fit.w && at && /^(TEXTAREA|INPUT)$/.test(at.tagName) && deck.root.contains(at)) return;
      fit.w = iw;
      if (kind !== 'classic') {   // a phone, too: after the keyboard closes, iOS goes on reporting a shorter page, which left a black strip
        var standalone = onHomeScreen();
        var screenH = iw > ih ? Math.min(screen.width, screen.height) : Math.max(screen.width, screen.height), gap = screenH - ih;
        ih = standalone || (kind === 'tablet' && gap > 0 && gap <= 40) ? Math.max(ih, screenH) : ih;
        if (standalone) {
          document.documentElement.style.height = document.body.style.height = ih + 'px';
          root.scrollTo(0, 0);   // iOS moves the page up for the keyboard and may leave it there
        }
      }
      var aw = iw - ins.l - ins.r, ah = ih - ins.t - ins.b, portrait = ah > aw;
      var W, H, s;
      if (portrait) { aw = ih - ins.t - ins.b; ah = iw - ins.l - ins.r; }
      if (kind === 'phone') {   // edge to edge: the wallpaper runs under the notch, the grid keeps clear of it
        aw = portrait ? ih : iw; ah = portrait ? iw : ih; H = p.stageH; s = ah / H; W = Math.round(aw / s);
        deck.side = Math.max(portrait ? Math.max(ins.t, ins.b) : Math.max(ins.l, ins.r), 8 * s) / s + 12;
        ins = { t: 0, r: 0, b: 0, l: 0 };
      } else if (p.stageH) { H = p.stageH; W = Math.max(p.minW, Math.min(p.maxW, Math.round(H * aw / ah))); s = Math.min(aw / W, ah / H); }
      else { W = aw; H = ah; s = 1; }
      deck.scale = s;
      deck.resize(W, H);
      var r = deck.root;
      r.style.webkitTransform = r.style.transform = 'scale(' + s + ')';
      r.style.left = ins.l + (aw - W * s) / 2 + 'px';
      r.style.top = ins.t + (ah - H * s) / 2 + 'px';
      if (deck.rotateEl) deck.rotateEl.style.display = portrait ? 'block' : 'none';
      if (PD.onFit) PD.onFit();
    }
    PD.refit = function () { clearTimeout(fit.t); fit.t = setTimeout(fit, 400); setTimeout(settle, 900); };
    if (kind === 'phone' && !PD.other && PD.windowsPC) PD.windowsPC();
    root.addEventListener('resize', function () { clearTimeout(fit.t); fit.t = setTimeout(fit, 60); });
    root.addEventListener('orientationchange', function () { setTimeout(fit, 300); });
    document.addEventListener('focusout', function () { PD.refit(); });   // once the keyboard is gone
    function settle() {   // the deck never scrolls as a page, so any offset is one the keyboard left behind
      var a = document.activeElement, v = root.visualViewport;
      if (a && (/^(TEXTAREA|INPUT)$/.test(a.tagName) || (a.tagName === 'IFRAME' && PD.typingThere))) return;
      if (root.pageYOffset || (v && v.offsetTop > 0 && v.scale === 1)) root.scrollTo(0, 0);
    }
    root.addEventListener('scroll', function () { clearTimeout(settle.t); settle.t = setTimeout(settle, 250); });

    if (navigator.getBattery) navigator.getBattery().then(function (b) {
      function upd() { PD.phoneBattery = { kind: kind === 'tablet' ? 'phone' : 'phone', name: 'This device', level: Math.round(b.level * 100), charging: b.charging }; }
      upd(); b.addEventListener('levelchange', upd); b.addEventListener('chargingchange', upd);
    });

    function login() {
      var box = el('div', '', '<div style="position:fixed;left:0;top:0;right:0;bottom:0;background:#000;color:#fff;font:15px -apple-system,Helvetica;text-align:center;padding-top:60px;z-index:99">' +
        'Enter the access code from the Mac<br><br><input id="pdCode" autocapitalize="none" autocorrect="off" style="font-size:18px;padding:8px;border-radius:9px;border:0;text-align:center;width:60%"><br><br>' +
        '<button id="pdGo" style="font-size:16px;padding:8px 22px;border-radius:16px;border:0;background:#0a84ff;color:#fff">Connect</button></div>');
      document.body.appendChild(box);
      document.getElementById('pdGo').onclick = function () {
        api.token = document.getElementById('pdCode').value.replace(/\s/g, '').toLowerCase();
        store('token', api.token); location.hash = 'k=' + api.token; location.reload();
      };
    }
    function start() {
      PD.loadLauncher(function (ok) {
        if (!ok) { setTimeout(start, 2000); return; }
        PD.loadLayout(function (layout) {
          var t0 = Date.now();
          deck.layout = layout;
          // A saved layout may need newer deck code than this page is running: compare, and load it when it changed.
          var built = null, code = function (cb) {
            api.req('GET', '/deck.js', null, function (s1, js) {
              if (s1 !== 200) { cb(null); return; }
              api.req('GET', '/deck.css', null, function (s2, css) { cb(s2 === 200 ? js + css : null); });
            });
          };
          code(function (t) { built = t; });
          var reload = deck.opts.reload = function () { PD.loadLauncher(function () { PD.loadLayout(function (l) { deck.setLayout(l); }); }); };
          fit();
          PD.live.page = deck.page;
          PD.live.on({
            data: function (d, s) { if (s === 200) timer.sync(d.timer); deck.update(d); if (s === 200) { deck.lockState(!!d.locked); deck.questionGone(!!d.locked); deck.meeting(d.teams); deck.upcoming(d); deck.approvals((d.approvals || []).filter(function (a) { return a.id !== deck.apDone; })); } deck.sleep(d, s); deck.voice(d.voice); },
            tick: function () { deck.tick(); },
            layoutChanged: function () { 
              if (deck.arranging || deck.dragging) { deck.pendingReload = true; return; }
              code(function (t) { if (t && built && t !== built) location.reload(); else reload(); });
            }
          });
          PD.live.start(kind, kind === 'classic' ? 2500 : 2000);
          if (kind !== 'classic') PD.followMusic();
          if (/diag/.test(location.search)) {   // ?diag: report render stats and a heartbeat to the Mac log
            PD.diag(kind, 'rendered ' + document.querySelectorAll('.tile').length + ' tiles, ' + document.querySelectorAll('.key').length + ' keys in ' + (Date.now() - t0) + 'ms; stage ' + deck.W + 'x' + deck.H + ' scale ' + deck.scale + '; window ' + root.innerWidth + 'x' + root.innerHeight + ' dpr ' + root.devicePixelRatio);
            var beats = 0, hb = setInterval(function () { PD.diag(kind, 'alive ' + (++beats * 5) + 's page ' + deck.page); if (beats >= 12) clearInterval(hb); }, 5000);
          }
        });
      });
    }
    api.req('GET', api.url('/info'), null, function (s) {
      if (s === 403 || !api.token) { login(); return; }
      start();
    });
    return deck;
  };
})(window);
