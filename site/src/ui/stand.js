import { COLORS, BODIES, setAccent, accent, swatches, memory } from './common.js';
import { FIELDS, phoneFromMeasures } from '../stand/measure.js';
import { stl, threeMF, layOut, zip } from '../stand/export.js';
import { makePrompt } from '../stand/prompt.js';
import data from '../data/phones.json';
import cfg from '../../site.config.js';

const $ = (id) => document.getElementById(id), T = JSON.parse($('words').textContent), up = document.documentElement.lang === 'he' ? '../' : './';
const form = $('form'), sel = $('phone'), box = $('measure'), wait = $('wait');
const all = [...data.complete, ...data.partial], find = (id) => all.find((p) => p.id === id);
const PLUG = ['headW', 'headH', 'reach', 'front'], CASE = ['caseT', 'caseLip', 'caseButton'];
let view = null, result = null, job = 0, colors = { frame: accent(), body: memory.get('body') in BODIES ? memory.get('body') : 'bone' };

// ---- picture
import('./scene.js').then((S) => {
  view = S.canDraw() ? S.createScene($('view'), { screen: up + 'img/screen-main.webp', plate: true }) : null;
  if (!view) { wait.textContent = T.err.nogl; wait.classList.add('stay'); return; }
  view.color('frame', COLORS[colors.frame]); view.color('body', BODIES[colors.body]);
  if (result) view.show(result);
  if (import.meta.env.DEV) window.standView = view;
});
swatches($('frame'), COLORS, colors.frame, (k) => { colors.frame = k; const c = setAccent(k); view?.color('frame', c); link(); });
swatches($('body'), BODIES, colors.body, (k) => { colors.body = k; memory.set('body', k); view?.color('body', BODIES[k]); link(); });
document.querySelector('.views').addEventListener('click', (e) => {
  const b = e.target.closest('button'); if (!b || !view) return;
  document.querySelectorAll('.views button').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
  view.setMode(b.dataset.view === 'print' ? 'print' : 'desk'); if (b.dataset.view !== 'print') view.look(b.dataset.view);
});

// ---- measuring
function fields(base) {
  const groups = [...new Set(FIELDS.map((f) => f.group))];
  box.innerHTML = groups.map((g) => `<fieldset><legend>${T.groups[g]}</legend>${FIELDS.filter((f) => f.group === g).map((f) => {
    const [l, h] = T.fields[f.id], head = `<span>${l}${h ? `<small>${h}</small>` : ''}<em id="e-${f.id}"></em></span>`;
    return f.choice ? `<label class="num" data-f="${f.id}">${head}<select id="m-${f.id}"><option value="">${T.choose}</option>${f.choice.map((c) => `<option value="${c}">${T.edges[c]}</option>`).join('')}</select></label>`
      : `<label class="num" data-f="${f.id}">${head}<span class="mm"><input id="m-${f.id}" type="number" inputmode="decimal" step="0.1" min="${f.min}" max="${f.max}" aria-describedby="e-${f.id}" value="${base?.[f.id] ?? ''}"><i>mm</i></span></label>`;
  }).join('')}</fieldset>`).join('') + '<p class="left" id="left" role="status"></p>';
}
const measured = () => Object.fromEntries(FIELDS.map((f) => [f.id, $('m-' + f.id)?.value ?? '']));

// ---- one stand from the form
function read() {
  const base = find(sel.value), opt = { fit: form.fit.value, plug: Object.fromEntries(PLUG.map((k) => [k, Number($(k).value)])), caseT: 0, caseLip: 0, caseButton: 0 };
  if ($('hasCase').checked) CASE.forEach((k) => { opt[k] = Number($(k).value); });
  for (const k of [...PLUG, ...($('hasCase').checked ? CASE : [])]) { const i = $(k), ok = i.value !== '' && i.checkValidity(); i.setAttribute('aria-invalid', String(!ok)); if (!ok) return { bad: true, base, opt }; }
  if (base && data.complete.includes(base)) return { phone: base, base, opt };
  const v = measured(), { phone, errors } = phoneFromMeasures(v, base || { name: '' });
  let left = 0;
  for (const f of FIELDS) {
    const row = box.querySelector(`[data-f="${f.id}"]`), on = !f.when || f.when(v), er = on && errors[f.id]; row.hidden = !on;
    if (er === 'missing') left++;
    $('e-' + f.id).textContent = er && er !== 'missing' ? T.errors[er] : ''; row.classList.toggle('bad', !!er && er !== 'missing');
  }
  $('left').textContent = left ? T.leftText.replace('{n}', left) : '';
  return { phone, base, opt };
}
const worker = new Worker(new URL('../stand/worker.js', import.meta.url), { type: 'module' });
let timer = 0, state = null;
const buttons = () => [...document.querySelectorAll('[data-part]'), $('all')];
function off(msg, bad) { result = null; $('view').classList.toggle('empty', msg !== T.busy); if (msg !== T.busy) { $('checks').innerHTML = ''; $('checksum').textContent = '–'; } buttons().forEach((b) => { b.disabled = true; }); $('get').classList.toggle('stop', !!bad); if (msg !== undefined) { wait.textContent = msg; wait.hidden = !msg; wait.classList.toggle('bad', !!bad); } }
function update(now) {
  clearTimeout(timer); state = read(); source(); prompt(); link();
  if (!state.phone) { off(state.bad ? T.errors.range : data.partial.includes(state.base) ? T.partial : T.other); job++; return; }
  off(T.busy); timer = setTimeout(() => worker.postMessage({ job: ++job, phone: state.phone, options: state.opt }), now ? 0 : 180);
}
worker.onmessage = ({ data: r }) => {
  if (r.job !== job) return;
  if (!r.ok) { off(T.err[r.code] || T.err.failed, true); return; }
  const bed = Number($('bed').value), fit = r.check.items.find((i) => i.id === 'fits-bed'); fit.ok = r.check.maxSide <= bed - 2; r.check.ok = r.check.items.every((i) => i.ok);
  result = r; wait.hidden = true; $('view').classList.remove('empty'); view?.show(r); checks(r.check); $('get').classList.toggle('stop', !r.check.ok);
  buttons().forEach((b) => { b.disabled = !r.check.ok; });
  if (!r.check.ok) { wait.hidden = false; wait.classList.add('bad'); wait.textContent = T.failShort; }
  document.querySelectorAll('[data-part]').forEach((b) => { const n = b.dataset.part, s = r.sizes[n].map((v) => Math.round(v)).join(' × '); b.querySelector('small')?.remove(); b.insertAdjacentHTML('beforeend', `<small><bdi dir="ltr">${s}</bdi> ${T.size}, <bdi>${Math.max(1, Math.round(r.grams[n]))}</bdi> ${T.grams}</small>`); });
};
worker.onerror = () => off(T.err.failed, true);
function checks(c) {
  const by = new Map();
  for (const i of c.items) { const k = i.id.split(':')[0], e = by.get(k) || { ok: true, v: [] }; e.ok &&= i.ok; if (!i.ok) e.v.push(i.id.split(':')[1] ? `${i.id.split(':')[1]} ${i.value}` : i.value); by.set(k, e); }
  const bad = [...by.values()].filter((e) => !e.ok).length;
  $('checksum').textContent = bad ? T.fail.replace('{n}', bad).replace('{m}', by.size) : T.pass.replace('{n}', by.size);
  $('checks').innerHTML = [...by].map(([k, e]) => `<li class="${e.ok ? 'ok' : 'no'}">${T.check[k] || k}${e.ok ? '' : ` <bdi dir="ltr">${e.v.join(', ')}</bdi>`}</li>`).join('');
}
function source() {
  const p = state.base, s = $('source'); s.textContent = '';
  if (!p) return;
  const add = (t) => s.append(t + ' ');
  if (data.complete.includes(p)) { add(p.brand === 'Samsung' ? T.samsung : T.apple); if (p.camSource === 'computed') add(T.camComputed); if (p.camSource === 'scaled') add(T.camScaled); }
  const a = document.createElement('a'); a.href = p.source; a.textContent = T.source; s.append(a);
  if (cfg.printed.includes(p.id)) s.append(' ' + T.printed);
}
function prompt() {
  const p = state.base, c = $('hasCase').checked ? Number($('caseT').value) : 0;
  $('prompt').value = makePrompt({ phone: p && !data.complete.includes(p) ? p : null, plug: state.opt.plug, caseT: c, repo: cfg.repo || '' });
}

// ---- files
const save = (bytes, name, type) => { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([bytes], { type })); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 4000); };
const slug = () => (state.base?.id || 'my-phone');
const format = () => document.querySelector('[name=format]:checked').value;
const file = (n) => format() === 'stl' ? stl(result.files[n], `${slug()} ${n} mm`) : threeMF([{ name: n, mesh: result.files[n] }], `${slug()} ${n}`);
document.querySelectorAll('[data-part]').forEach((b) => b.addEventListener('click', () => { if (result) save(file(b.dataset.part), `${slug()}-${b.dataset.part}.${format()}`, format() === 'stl' ? 'model/stl' : 'model/3mf'); }));
$('all').addEventListener('click', () => {
  if (!result) return;
  const o = state.opt, z = {};
  for (const n of Object.keys(result.files)) z[`${n}.${format()}`] = file(n);
  if (format() === '3mf') z['test_first.3mf'] = threeMF(layOut(['fit_test', 'color_frame'].map((n) => ({ name: n, mesh: result.files[n] }))), slug() + ' test first');
  z['READ-ME-FIRST.txt'] = new TextEncoder().encode(`Stand for ${state.phone.name || 'my phone'}
Made at ${cfg.domain || cfg.name}${location.hash}

NOT YET TESTED IN PRINT. Print fit_test and color_frame first and try the phone, the plug and the button in them.

Material PETG, 0.2 mm layers, no supports.
fit_test      3 walls, 15% infill
color_frame   4 walls, 100% infill, lying as in the file
stand_body    4 walls, 20% infill, base down
side_button   4 walls, 100% infill
Also needed: four rubber feet, 12 mm across and 2.5 mm or taller, and a zip tie.

Phone ${state.phone.len} x ${state.phone.wid} x ${state.phone.thk} mm${state.base?.source ? ', from ' + state.base.source : ', measured by hand'}
Case ${o.caseT ? `${o.caseT} mm, rim ${o.caseLip} mm, button ${o.caseButton} mm` : 'none'}. Fit: ${o.fit}.
Plug head ${o.plug.headW} x ${o.plug.headH} mm, stands out ${o.plug.reach} mm, middle to front ${o.plug.front} mm. The plug opening takes a head up to ${o.plug.headW + 2} mm wide.
`);
  save(zip(z), `${slug()}-stand.zip`, 'application/zip');
});
const say = (t) => { $('said').textContent = t; setTimeout(() => { $('said').textContent = ''; }, 2600); };
const copy = async (t, ok) => { try { await navigator.clipboard.writeText(t); return ok; } catch { return T.copyFail; } };
$('copy').addEventListener('click', async () => { const b = $('copy'), was = b.textContent, m = await copy($('prompt').value, T.copied); b.textContent = m; if (m !== T.copied) $('prompt').select(); setTimeout(() => { b.textContent = was; }, 2400); });
$('share').addEventListener('click', async () => say(await copy(location.href, T.linkCopied)));

// ---- the address holds the whole stand, so a link brings it back
function link() {
  if (!state) return;
  const q = new URLSearchParams({ phone: sel.value });
  if (form.fit.value !== 'normal') q.set('fit', form.fit.value);
  if ($('hasCase').checked) q.set('case', CASE.map((k) => $(k).value).join('_'));
  if (PLUG.some((k) => $(k).value !== $(k).defaultValue)) q.set('plug', PLUG.map((k) => $(k).value).join('_'));
  if (!box.hidden) { const v = measured(); if (Object.values(v).some(Boolean)) q.set('mm', FIELDS.map((f) => v[f.id]).join('_')); }
  if (colors.frame !== 'sage') q.set('frame', colors.frame); if (colors.body !== 'bone') q.set('body', colors.body);
  history.replaceState(null, '', '#' + q);
}
function choose() { const p = find(sel.value), full = data.complete.includes(p); box.hidden = full; if (!full) fields(p); }
function restore() {
  const q = new URLSearchParams(location.hash.slice(1)), id = q.get('phone');
  sel.value = id && [...sel.options].some((o) => o.value === id) ? id : 'iphone-12';
  choose();
  const fill = (keys, s) => s && s.split('_').forEach((x, i) => { const e = keys[i] && $(keys[i]); if (e && /^[\w.]*$/.test(x)) e.value = x; });
  if (['tight', 'loose'].includes(q.get('fit'))) form.fit.value = q.get('fit');
  if (q.get('case')) { $('hasCase').checked = true; $('caseBox').hidden = false; fill(CASE, q.get('case')); }
  fill(PLUG, q.get('plug')); if (!box.hidden) fill(FIELDS.map((f) => 'm-' + f.id), q.get('mm'));
  for (const [k, list] of [['frame', COLORS], ['body', BODIES]]) if (q.get(k) in list) $(k).querySelector(`[data-k="${q.get(k)}"]`).click();
}
form.addEventListener('submit', (e) => e.preventDefault());
sel.addEventListener('change', () => { choose(); update(true); });
form.addEventListener('input', (e) => { if (e.target === sel || e.target.closest('.swatches')) return; if (e.target.id === 'hasCase') $('caseBox').hidden = !e.target.checked; update(); });
restore(); update(true);
