// An invented computer. Every name, song, meeting and number here is made up. `profile` is 'mac' or 'windows': the Windows
// one answers with the features a Windows host can offer, so the phone interface can be checked before that host exists.
const H = 3600e3;

function squircle(a, b, body) {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120"><defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1"><stop stop-color="${a}"/><stop offset="1" stop-color="${b}"/></linearGradient></defs><path d="M60 4c40 0 56 16 56 56s-16 56-56 56S4 100 4 60 20 4 60 4z" fill="url(#g)"/><g fill="none" stroke="#fff" stroke-width="7" stroke-linecap="round" stroke-linejoin="round">${body}</g></svg>`;
}
const ICONS = {
  Player: squircle('#2fb67c', '#0f7f5c', '<path d="M46 76V42l34-8v34"/><circle cx="38" cy="76" r="8" fill="#fff"/><circle cx="72" cy="68" r="8" fill="#fff"/>'),
  Browser: squircle('#4aa8ff', '#1d62d6', '<circle cx="60" cy="60" r="28"/><path d="M32 60h56M60 32c16 18 16 38 0 56M60 32c-16 18-16 38 0 56"/>'),
  Files: squircle('#7fb4d8', '#41729c', '<path d="M32 80V42h20l8 9h28v29z"/>'),
  Chat: squircle('#8d79f2', '#5a3fd0', '<path d="M34 38h52v34H58L44 85V72H34z"/>'),
  Editor: squircle('#3a4250', '#1a1f28', '<path d="M46 44 30 60l16 16M74 44l16 16-16 16"/>'),
  Notes: squircle('#f7c948', '#dd9a17', '<path d="M38 42h44M38 60h44M38 78h26"/>'),
  Mail: squircle('#58c3f0', '#2a7fd0', '<path d="M32 42h56v38H32zM32 44l28 22 28-22"/>'),
  Calls: squircle('#53c26a', '#238445', '<path d="M32 44h34v32H32zM66 56l20-11v30L66 64"/>'),
  Settings: squircle('#9aa1ab', '#5d646f', '<path d="M34 46h28M80 46h6M34 74h6M58 74h28"/><circle cx="71" cy="46" r="8"/><circle cx="49" cy="74" r="8"/>'),
};
export const ART = '<svg xmlns="http://www.w3.org/2000/svg" width="600" height="600" viewBox="0 0 600 600"><defs><linearGradient id="s" x1="0" y1="0" x2="0" y2="1"><stop stop-color="#0d3b3a"/><stop offset=".55" stop-color="#2f7d6a"/><stop offset="1" stop-color="#f0c27a"/></linearGradient></defs><rect width="600" height="600" fill="url(#s)"/><circle cx="420" cy="330" r="86" fill="#ffe3ad"/><path d="M0 420 130 300l90 78 120-140 260 230v132H0z" fill="#12403c"/><path d="M0 500q160-70 320-10t280-30v140H0z" fill="#0a2826"/></svg>';

const id = n => 'demo:' + n, app = (n, pos) => ({ t: 'app', path: id(n), name: n, pos });
const w = (n, s, pos) => ({ t: 'w', w: n, s, pos }), act = (a, pos, s) => ({ t: 'action', a, pos, ...(s && { s }) });
const layout = () => ({
  v: 1, theme: 'night', wallpaper: 'graphite', accent: '#6D8A6C', glass: true, notifications: { enabled: true, badges: true },
  devices: { phone: { gridV: 2, density: 'comfortable', labels: true, dock: { on: false, items: [] }, pages: [
    { id: 'main', name: 'Main', icon: 'house', items: [w('music', 'l', [0, 0]), w('volume', 'w', [0, 2]), app('Player', [4, 0]), app('Browser', [5, 0]), app('Editor', [6, 0]), app('Chat', [4, 1]), app('Notes', [5, 1]), app('Files', [6, 1]), w('claudecode', 'b', [4, 2])] },
    { id: 'ai', name: 'AI', icon: 'sparkles', items: [w('claudecode', 'n', [0, 0]), w('usage', 'g', [3, 0])] },
    { id: 'audio', name: 'Audio', icon: 'headphones', items: [w('mixer', 'g', [0, 0]), w('volume', 'v', [4, 0]), act('audioout', [5, 0], 's'), act('micmute', [5, 1], 's'), app('Player', [5, 2]), app('Settings', [6, 2])] },
    { id: 'day', name: 'Day', icon: 'calendar', items: [w('calendar', 'x', [0, 0]), app('Mail', [5, 0]), app('Calls', [6, 0]), app('Notes', [5, 1]), app('Chat', [6, 1]), w('timer', 's', [5, 2])] },
    { id: 'computer', name: 'Controls', icon: 'desktop', items: [act('focus', [0, 0], 's'), act('sleep', [2, 0], 's'), act('dark', [4, 0]), act('leftright', [0, 1]), act('fill', [1, 1]), act('screenshot', [2, 1]), app('Settings', [3, 1]), app('Files', [4, 1]), act('rest', [0, 2], 's'), act('awake', [2, 2], 's'), act('micmute', [4, 2]), w('brightness', 'v', [5, 0]), w('volume', 'v', [6, 0])] },
  ] } },
});

const MONITORS = [{ id: 'm1', name: 'Demo 27', now: 15, inputs: [{ id: 15, name: 'DisplayPort' }, { id: 17, name: 'HDMI 1' }, { id: 18, name: 'HDMI 2' }] }, { id: 'm2', name: 'Demo 24', now: 17, inputs: [{ id: 17, name: 'HDMI 1' }, { id: 27, name: 'USB-C' }] }];
const VOICE = ['Lounge', 'Game Night', 'Study Room', 'Music', 'Away'].map((name, i) => ({ id: String(100 + i), name }));
const all = Object.fromEntries(['apps', 'music', 'volume', 'outputs', 'mixer', 'micmute', 'brightness', 'inputs', 'dark', 'awake', 'display', 'focus', 'windows', 'screenshot', 'calendar', 'meeting', 'sessions', 'approvals', 'usage', 'timer', 'notifications', 'status'].map(f => [f, { state: 'on' }]));
const PROFILES = {
  mac: { name: 'Studio', os: 'macos', features: { ...all, timer: { state: 'on', systemClock: true } } },
  windows: { name: 'Studio PC', os: 'windows', features: { ...without(all, ['focus']), timer: { state: 'on', systemClock: false }, calendar: { state: 'setup', reason: 'Choose a calendar in Redeck on the computer' } } },
};
function without(o, names) { return Object.fromEntries(Object.entries(o).filter(([k]) => !names.includes(k))); }

export function computer(profile = 'mac') {
  const P = PROFILES[profile], T0 = Date.now(), day = (h, m = 0, d = 0) => { const t = new Date(); return new Date(t.getFullYear(), t.getMonth(), t.getDate() + d, h, m).getTime(); };
  const S = { locked: false, asleep: false, volume: .56, brightness: .72, dark: true, awake: false, micMuted: false, playing: true, pos: 74, posAt: T0, song: 0, musicV: 1, layoutV: 1, layout: layout(), timer: null, meeting: null, approvals: [], launched: [] };
  const SONGS = [['Low Tide', 'Marble Coast', 238], ['שעת בין ערביים', 'להקת החוף', 201], ['North Window', 'Ada Vale', 254]];
  const mixer = [{ id: 'player', name: 'Player', volume: .8, playing: true, path: id('Player') }, { id: 'browser', name: 'Browser', volume: .35, playing: true, path: id('Browser') }, { id: 'chat', name: 'Chat', volume: .6, playing: true, path: id('Chat') }];
  const outputs = [{ name: profile === 'mac' ? 'Built-in Speakers' : 'Speakers', on: true, builtIn: true }, { name: 'Headphones', on: false }, { name: 'Living Room', on: false }];
  const sessions = [
    { pid: 1, name: 'Checkout page', status: 'busy', since: T0 - 4 * 60e3, cwd: '/demo/shop', canOpen: true },
    { pid: 2, name: 'Release notes', status: 'idle', since: T0 - 2 * 60e3, cwd: '/demo/app', canOpen: true, question: { key: 'k1', ask: 'Which version number should this release get?', recap: 'The changelog is written. Eleven fixes and one new feature.', answers: [{ label: '2.4.0', line: 'A new feature', can: true }, { label: '2.3.1', line: 'Fixes only', can: true }] } },
    { pid: 3, name: 'תוסף מזג אוויר', status: 'idle', finished: T0 - 3 * 60e3, since: T0 - 3 * 60e3, cwd: '/demo/widgets', canOpen: true },
    { pid: 4, name: 'Garden planner', status: 'idle', since: T0 - 5 * H, cwd: '/demo/garden', canOpen: true }];
  const events = () => [
    ['Morning walk', day(8), day(8, 40), '#6D8A6C'], ['Design review', day(11), day(11, 45), '#3e8ed0', 'Meet'], ['ארוחת צהריים עם נועה', day(13), day(14), '#e0a030'], ['Pottery class', day(18, 30), day(20), '#c0607a'],
    ['Team stand-up', day(9, 30, 1), day(9, 45, 1), '#3e8ed0', 'Zoom'], ['Dentist', day(16, 0, 1), day(16, 30, 1), '#8d79f2'],
  ].map(([title, start, end, color, join], i) => ({ key: 'e' + i, title, start, end, color, join: join || '', allDay: false, away: false })).filter(e => e.end > Date.now());
  const waiters = new Set();

  function music() {
    const s = SONGS[S.song], now = Date.now();
    if (S.playing) S.pos = (S.pos + (now - S.posAt) / 1000) % s[2];
    S.posAt = now;
    return { app: 'Player', id: 'song' + S.song, title: s[0], artist: s[1], album: '', playing: S.playing, hasArt: true, duration: s[2], position: S.pos };
  }
  function musicChanged() { S.musicV++; for (const w of waiters) w(); waiters.clear(); }
  function timer() {
    const t = S.timer; if (!t) return null;
    const left = t.state === 'running' ? Math.max(0, (t.end - Date.now()) / 1000) : t.left;
    if (t.state === 'running' && !left) t.state = 'done';
    return { state: t.state, total: t.total, left, end: t.end, clock: profile === 'mac' };
  }
  const usagePart = (n, f, k) => { const bars = Array.from({ length: n }, (_, i) => Math.max(0, Math.round(f(i) * 100) / 100)), usd = bars.reduce((a, b) => a + b, 0), tokens = usd * 9e5; return { usd, tokens, cached: tokens * .91, written: tokens * .01, answers: 40 * k, unknown: 0, bars, models: [{ model: 'claude-opus-5-6', usd: usd * .7, tokens: tokens * .6 }, { model: 'claude-sonnet-5-6', usd: usd * .22, tokens: tokens * .3 }, { model: 'claude-haiku-5-5', usd: usd * .08, tokens: tokens * .1 }] }; };

  return {
    state: S, name: P.name, os: P.os, features: P.features,
    snapshot() {
      return {
        now: Date.now(), zone: -new Date().getTimezoneOffset(), locked: S.locked, asleep: S.asleep, layout: S.layoutV, timer: timer(),
        name: P.name, dark: S.dark, music: music(), meeting: S.meeting, approvals: S.approvals,
        controls: { volume: S.volume, brightness: S.brightness, dark: S.dark, awake: S.awake, micMuted: S.micMuted, output: outputs.find(o => o.on).name, perf: { cpu: 18, mem: 52, disk: 41 } },
        batteries: [{ name: P.name, kind: 'laptop', level: 82, charging: true }, { name: 'Headphones', kind: 'headphones', level: 64, charging: false }],
        notifications: { access: 'ok', seq: 0, badges: { [id('Chat')]: '2' }, items: [] },
        calendar: P.features.calendar.state === 'on' ? { status: 'ok', events: events() } : { status: 'setup', events: [] },
      };
    },
    layout: () => S.layout,
    saveLayout(l) { S.layout = l; return { ok: true, version: ++S.layoutV }; },
    apps: () => ({ selected: [], all: Object.keys(ICONS).map(n => ({ id: id(n), name: n })) }),
    icon: i => ICONS[String(i).replace('demo:', '')],
    launch(i) { if (!ICONS[String(i).replace('demo:', '')]) return null; S.launched.push(i); return { ok: true }; },
    music(v, done) {   // answers when something changed since version v, or after 20 s
      const answer = () => { clearTimeout(t); waiters.delete(answer); done({ v: S.musicV, music: music() }); };
      const t = setTimeout(answer, 20e3); waiters.add(answer);
      if (v !== S.musicV) answer();
    },
    media(cmd) {
      if (cmd === 'playpause') { music(); S.playing = !S.playing; }
      if (cmd === 'next' || cmd === 'previous') { S.song = (S.song + (cmd === 'next' ? 1 : SONGS.length - 1)) % SONGS.length; S.pos = 0; }
      musicChanged(); return { ok: true };
    },
    mixer: () => ({ ok: true, apps: mixer }),
    setMixer(b) {
      const a = mixer.find(x => x.id === b.id); if (!a) return { ok: false, error: 'gone' };
      if (b.action === 'mute') [a.volume, a.was] = a.volume < .005 ? [a.was || .5, a.volume] : [0, a.volume]; else a.volume = clamp(b.value);
      return { ok: true, apps: mixer };
    },
    outputs: () => ({ ok: true, outputs, devices: outputs.map(o => ({ name: o.name, on: o.on, detail: o.name === 'Headphones' ? '64%' : '', sections: [] })) }),
    setOutput(b) { if (!outputs.some(o => o.name === b.device)) return { ok: false, error: 'gone' }; for (const o of outputs) o.on = o.name === b.device; return this.outputs(); },
    control(cmd, value) {
      if (cmd === 'volume' || cmd === 'brightness') { if (typeof value !== 'number') return null; S[cmd] = clamp(value); }
      else if (cmd === 'dark' || cmd === 'awake') S[cmd] = !S[cmd];
      else if (cmd === 'micmute') S.micMuted = !S.micMuted;
      else if (cmd === 'sleepdisplay') S.asleep = true;
      else if (cmd === 'wake') S.asleep = false;
      else if (cmd === 'output') { const i = outputs.findIndex(o => o.on), n = outputs[(i + 1) % outputs.length]; this.setOutput({ device: n.name }); return { ok: true, name: n.name }; }
      return { ok: true };
    },
    join(key) { const e = events().find(x => x.key === key && x.join); return e ? { ok: true, service: e.join } : null; },
    discord() { S.meeting = { app: 'Discord', since: Date.now(), mic: true, deaf: false, channel: 'Lounge', has: ['channel', 'deaf', 'leave', 'mic'] }; },
    inputs() { return { ok: true, monitors: MONITORS.map(({ until, ...m }) => ({ ...m, quiet: Date.now() < (until || 0) })), silent: 1 }; },
    // after a switch the first answers again in 5 seconds, the second stays quiet
    setInput(b) { const m = MONITORS.find(m => m.id === b.monitor); if (!m || !m.inputs.some(i => i.id === b.input)) return { ok: false, error: m ? 'no-input' : 'gone' }; m.now = b.input; m.until = Date.now() + (m.id === 'm1' ? 5000 : 3600e3); return { ok: true }; },
    channels() { return { ok: true, now: S.meeting?.app ? VOICE.find(c => c.name === S.meeting.channel)?.id : null, channels: S.meeting?.app ? VOICE : [] }; },
    move(id) { const c = VOICE.find(c => c.id === id); if (!c || !S.meeting?.app) return { ok: false, error: 'no-channel' }; S.meeting.channel = c.name; return { ok: true, meeting: S.meeting }; },
    meeting(press) {
      if (press === 'join') { S.meeting = { since: Date.now(), mic: false, camera: false, hand: false, share: false, has: ['camera', 'hand', 'leave', 'mic', 'share'] }; return { ok: true, meeting: S.meeting }; }
      if (!S.meeting) return { ok: false, error: 'no-meeting' };
      if (press === 'leave') S.meeting = null; else S.meeting[press] = !S.meeting[press];
      return { ok: true, meeting: S.meeting };
    },
    sessions: () => ({ sessions, usage: { limits: [{ group: 'weekly', percent: 38, resets: new Date(T0 + 3 * 24 * H).toISOString() }] } }),
    session(b) {
      const s = sessions.find(x => x.pid === b.pid); if (!s) return { ok: false, result: 'gone' };
      if (b.do === 'answer') { if (s.question?.key !== b.key || !s.question.answers[b.pick]) return { ok: false, result: 'changed' }; s.status = 'busy'; s.since = Date.now(); s.question = undefined; return { ok: true, result: 'sent' }; }
      if (b.do === 'dismiss') s.question = undefined;
      s.finished = undefined; return { ok: true };
    },
    ask(a) { const x = { id: Math.random().toString(36).slice(2), at: Date.now(), ...a }; S.approvals.push(x); return x.id; },
    approve(i, ok) { const n = S.approvals.findIndex(a => a.id === i); if (n < 0) return { ok: false }; S.approvals.splice(n, 1); S.lastAnswer = ok; return { ok: true }; },
    usage: () => ({ ready: true, at: Date.now(), day: usagePart(24, i => i < 8 || i > new Date().getHours() ? 0 : 1.2 + 1.1 * Math.sin(i * 1.7), 1), week: usagePart(7, i => 9 + 6 * Math.sin(i * 2.1), 7), month: usagePart(30, i => 8 + 6 * Math.sin(i * 1.3), 30), days: Array.from({ length: 30 }, (_, i) => day(0, 0, i - 29)) }),
    timer(b) {
      const t = S.timer; timer();
      if (b.do === 'start') { if (!(b.minutes >= 1 && b.minutes <= 600)) return { ok: false, error: 'bad-length' }; if (t && t.state !== 'done') return { ok: false, error: 'busy' }; S.timer = { state: 'running', total: b.minutes * 60, end: Date.now() + b.minutes * 60e3, left: b.minutes * 60 }; }
      else if (b.do === 'stop') S.timer = null;
      else if (!t || t.state !== (b.do === 'pause' ? 'running' : 'paused')) return { ok: false, error: 'not-now' };
      else if (b.do === 'pause') { t.left = (t.end - Date.now()) / 1000; t.state = 'paused'; } else { t.end = Date.now() + t.left * 1000; t.state = 'running'; }
      return { ok: true, timer: timer() };
    },
    clearNotifications: () => ({ ok: true }),
  };
}
const clamp = v => Math.max(0, Math.min(1, +v || 0));
